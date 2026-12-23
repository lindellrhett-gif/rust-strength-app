import { useQueryClient } from '@tanstack/react-query';
import { Stack, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, LoadingView } from '@/components';
import { CreateExerciseModal } from '@/components/CreateExerciseModal';
import { SelectSheet, type Option } from '@/components/SelectSheet';
import { useCreateExercise, useExercises } from '@/data/exercises';
import { useProfile } from '@/data/profile';
import { ImportRefusedError, pickCsvFile, refreshAfterImport, sendImportChunk } from '@/data/workoutImport';
import { createMatcher, type MatchQuality } from '@/domain/exerciseMatch';
import { chunkWorkouts, planImport, type ExerciseChoice, type ImportWorkoutPayload } from '@/domain/importPlan';
import { asLoadType, exerciseSublabel } from '@/domain/loadType';
import {
  ImportFileError,
  SOURCE_LABEL,
  workoutsInUnit,
  describeSkipped,
  distinctExercises,
  mergeSkipped,
  parseWorkoutFile,
  type ParsedFile,
  type SkipCounts,
  type WeightUnit,
} from '@/domain/workoutImport';
import { formatDate } from '@/lib/dates';
import { useIsOnline } from '@/lib/network';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** One exercise in the file, and where its sets go. */
interface Pick {
  exerciseId: string | null;
  quality: MatchQuality;
  /** Left out on purpose. */
  skip: boolean;
}

interface Progress {
  chunks: ImportWorkoutPayload[][];
  /** The unit the chunks' weights are in. */
  unit: WeightUnit;
  /** Chunks confirmed by the server. */
  done: number;
  added: number;
  duplicates: number;
  sets: number;
  error: string | null;
  /** The error is the server refusing one workout, which can be skipped. */
  refused: boolean;
  /** Workouts the server refused and the person chose to leave out. */
  refusedSkipped: number;
  finished: boolean;
}

const OFFLINE = 'You’re offline. Importing needs a connection, so connect and try again.';

/**
 * Import workouts from a Strong, Hevy or Rust Strength CSV: pick the file,
 * check how each exercise matches, then send it in chunks. Opened from
 * Profile > Your data.
 */
export default function ImportWorkouts() {
  const router = useRouter();
  const client = useQueryClient();
  const online = useIsOnline();
  const profile = useProfile();
  const exercises = useExercises();
  const createExercise = useCreateExercise();

  const [reading, setReading] = useState(false);
  const [file, setFile] = useState<{ name: string; parsed: ParsedFile } | null>(null);
  const [unit, setUnit] = useState<WeightUnit>('lb');
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [choosingFor, setChoosingFor] = useState<string | null>(null);
  const [creatingFor, setCreatingFor] = useState<{ key: string; name: string } | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [planSkipped, setPlanSkipped] = useState<SkipCounts>({});
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  // Exercises made here count at once, before the library refetches them,
  // or their sets would be planned as skipped in between.
  const [madeHere, setMadeHere] = useState<NonNullable<typeof exercises.data>>([]);
  const library = useMemo(() => {
    if (!exercises.data) return undefined;
    const known = new Set(exercises.data.map((e) => e.id));
    return [...exercises.data, ...madeHere.filter((e) => !known.has(e.id))];
  }, [exercises.data, madeHere]);
  const byId = useMemo(() => new Map((library ?? []).map((e) => [e.id, e])), [library]);
  const options: Option[] = useMemo(
    () =>
      (library ?? []).map((e) => ({
        id: e.id,
        label: e.name,
        sublabel: exerciseSublabel(e.muscle_group, asLoadType(e.load_type)),
      })),
    [library],
  );
  const fileExercises = useMemo(() => (file ? distinctExercises(file.parsed.workouts) : []), [file]);

  const profileUnit: WeightUnit = profile.data?.unit ?? 'lb';

  const chooseFile = async () => {
    if (!online) {
      Alert.alert('No connection', OFFLINE);
      return;
    }
    if (!library) return;
    setReading(true);
    try {
      const picked = await pickCsvFile();
      if (!picked) return;
      const parsed = parseWorkoutFile(picked.text);
      if (parsed.workouts.length === 0) {
        Alert.alert('Nothing to import', 'This file has no sets the app can use.');
        return;
      }
      const matcher = createMatcher(library);
      const next: Record<string, Pick> = {};
      for (const e of distinctExercises(parsed.workouts)) {
        const m = matcher.match(e.name);
        next[e.key] = { exerciseId: m.exerciseId, quality: m.quality, skip: false };
      }
      setPicks(next);
      setUnit(parsed.unit ?? profileUnit);
      setFile({ name: picked.name, parsed });
      setProgress(null);
    } catch (e) {
      Alert.alert(
        'Couldn’t read that file',
        e instanceof ImportFileError || e instanceof Error ? e.message : 'Please try another file.',
      );
    } finally {
      if (mounted.current) setReading(false);
    }
  };

  const unmatched = fileExercises.filter((e) => !picks[e.key]?.skip && !picks[e.key]?.exerciseId).length;

  /** The choices as the plan takes them: skipped and unmatched names go nowhere. */
  const choices = useMemo(() => {
    const out: Record<string, ExerciseChoice | null> = {};
    for (const [key, p] of Object.entries(picks)) {
      const ex = p.exerciseId ? byId.get(p.exerciseId) : undefined;
      out[key] = !p.skip && ex ? { exerciseId: ex.id, loadType: asLoadType(ex.load_type) } : null;
    }
    return out;
  }, [picks, byId]);

  // Weights go in the profile's unit, converted here from the file's at
  // full precision (Strong writes 135 lb as 61.23492 kg).
  const bodyWeight = profile.data?.body_weight || null;
  const plan = useMemo(
    () =>
      file
        ? planImport(workoutsInUnit(file.parsed.workouts, unit, profileUnit), { choices, bodyWeight, unit: profileUnit })
        : null,
    [file, choices, bodyWeight, unit, profileUnit],
  );

  const runChunks = async (state: Progress) => {
    if (running.current || !file) return;
    running.current = true;
    let current: Progress = { ...state, error: null, refused: false };
    setProgress(current);
    try {
      for (let i = current.done; i < current.chunks.length; i++) {
        let result;
        try {
          result = await sendImportChunk(file.parsed.source, current.unit, current.chunks[i]);
        } catch (e) {
          // One workout the server won't take refuses its whole chunk: send
          // that chunk's workouts one by one instead, so only it is held up.
          if (!(e instanceof ImportRefusedError) || current.chunks[i].length === 1) throw e;
          const chunks = [...current.chunks];
          chunks.splice(i, 1, ...current.chunks[i].map((w) => [w]));
          current = { ...current, chunks };
          i--;
          continue;
        }
        current = {
          ...current,
          done: i + 1,
          added: current.added + result.added,
          duplicates: current.duplicates + result.duplicates,
          sets: current.sets + result.setsAdded,
        };
        // Leaving the screen doesn't stop the import: the rest still goes,
        // so the server isn't left holding half a file the user can't see.
        if (mounted.current) setProgress(current);
      }
      current = { ...current, finished: true };
    } catch (e) {
      const message = e instanceof Error && e.message ? e.message : 'Something went wrong.';
      current = {
        ...current,
        error: /network|fetch|offline/i.test(message) ? OFFLINE : message,
        refused: e instanceof ImportRefusedError,
      };
    } finally {
      running.current = false;
      if (current.done > 0) refreshAfterImport(client);
      if (mounted.current) setProgress(current);
    }
  };

  const start = () => {
    if (!plan || plan.workouts.length === 0) return;
    if (!online) {
      Alert.alert('No connection', OFFLINE);
      return;
    }
    setPlanSkipped(plan.skipped);
    void runChunks({
      chunks: chunkWorkouts(plan.workouts),
      unit: profileUnit,
      done: 0,
      added: 0,
      duplicates: 0,
      sets: 0,
      error: null,
      refused: false,
      refusedSkipped: 0,
      finished: false,
    });
  };

  const setPick = (key: string, patch: Partial<Pick>) =>
    setPicks((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));

  const skipUnmatched = () =>
    setPicks((prev) =>
      Object.fromEntries(Object.entries(prev).map(([k, p]) => [k, p.exerciseId ? p : { ...p, skip: true }])),
    );

  const importing = progress != null && !progress.finished && progress.error == null;

  // Android's back button and gesture skip the header, so they're held here
  // while chunks are going, as the iOS swipe is by gestureEnabled.
  useEffect(() => {
    if (!importing) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [importing]);

  if (profile.isLoading || exercises.isLoading) return <LoadingView />;
  const header = <Stack.Screen options={{ title: 'Import workouts', gestureEnabled: !importing, headerBackVisible: !importing }} />;

  // --- Sending, failed or done ------------------------------------------------
  if (progress) {
    const totalWorkouts = progress.chunks.reduce((n, c) => n + c.length, 0);
    const sent = progress.chunks.slice(0, progress.done).reduce((n, c) => n + c.length, 0);
    const skippedLines = describeSkipped(mergeSkipped(file?.parsed.skipped ?? {}, planSkipped));
    return (
      <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
        {header}
        <ScrollView contentContainerStyle={styles.content}>
          <Card title={progress.finished ? 'Done' : progress.error ? 'Stopped' : 'Importing'}>
            <Text style={text.body}>
              {progress.finished
                ? `${progress.added} ${progress.added === 1 ? 'workout' : 'workouts'} and ${progress.sets} sets added.`
                : `${sent} of ${totalWorkouts} workouts sent.`}
            </Text>
            <View style={styles.bar} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: totalWorkouts, now: sent }}>
              <View style={[styles.barFill, { width: `${totalWorkouts ? (100 * sent) / totalWorkouts : 0}%` }]} />
            </View>
            {progress.duplicates > 0 ? (
              <Text style={text.caption}>
                {progress.duplicates} {progress.duplicates === 1 ? 'workout was' : 'workouts were'} already in your log, so{' '}
                {progress.duplicates === 1 ? 'it was' : 'they were'} skipped.
              </Text>
            ) : null}
            {progress.refusedSkipped > 0 ? (
              <Text style={text.caption}>
                {progress.refusedSkipped} {progress.refusedSkipped === 1 ? 'workout' : 'workouts'} the server couldn’t
                take {progress.refusedSkipped === 1 ? 'was' : 'were'} left out.
              </Text>
            ) : null}
            {importing ? <Text style={text.caption}>Keep the app open until this finishes.</Text> : null}
            {progress.error ? (
              <>
                <Text style={[text.body, styles.warning]}>{progress.error}</Text>
                {progress.refused ? (
                  <>
                    <Text style={text.caption}>
                      What was sent is saved. The workout from{' '}
                      {formatDate(progress.chunks[progress.done][0].started_at)} can’t be imported as it is: leave it
                      out to send the rest.
                    </Text>
                    <Button
                      label="Leave it out and go on"
                      onPress={() =>
                        void runChunks({ ...progress, done: progress.done + 1, refusedSkipped: progress.refusedSkipped + 1 })
                      }
                      disabled={!online}
                    />
                  </>
                ) : (
                  <>
                    <Text style={text.caption}>
                      What was sent is saved. Try again to send the rest: workouts already imported are skipped.
                    </Text>
                    <Button label="Try again" onPress={() => void runChunks(progress)} disabled={!online} />
                  </>
                )}
              </>
            ) : null}
          </Card>

          {progress.finished && skippedLines.length > 0 ? (
            <Card title="Left out">
              {skippedLines.map((line) => (
                <Text key={line} style={text.bodyMuted}>
                  {line}
                </Text>
              ))}
            </Card>
          ) : null}

          {progress.finished ? (
            <>
              <Text style={text.caption}>
                Imported workouts are in your history, charts and weight suggestions. They don’t appear in the
                feed and don’t count toward streaks, XP, trophies or the leaderboard.
              </Text>
              <Button label="Done" onPress={() => router.back()} />
            </>
          ) : progress.error ? (
            <Button label="Close" variant="ghost" onPress={() => router.back()} />
          ) : null}
        </ScrollView>
      </SafeAreaView>
    );
  }

  // --- Choose a file ---------------------------------------------------------------
  if (!file) {
    return (
      <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
        {header}
        <ScrollView contentContainerStyle={styles.content}>
          <Card title="From another app">
            <Text style={text.bodyMuted}>
              Bring your history from Strong or Hevy, or a file you exported from Rust Strength. Export a CSV in
              the other app first, then choose it here.
            </Text>
            <Text style={text.bodyMuted}>
              In Strong or Hevy, the export is in Settings. Save the CSV file, then come back here.
            </Text>
            <Text style={text.bodyMuted}>
              You check how each exercise matches before anything is saved. Imported workouts go into your
              history, charts and weight suggestions. They aren’t posted to the feed and don’t count toward
              streaks, XP, trophies or the leaderboard.
            </Text>
            {!online ? <Text style={[text.body, styles.warning]}>{OFFLINE}</Text> : null}
            <Button label="Choose a file" onPress={() => void chooseFile()} loading={reading} disabled={!online || !library} />
          </Card>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // --- Review -----------------------------------------------------------------------
  const { parsed } = file;
  const first = parsed.workouts[0];
  const last = parsed.workouts[parsed.workouts.length - 1];
  const fileSkipped = describeSkipped(parsed.skipped);
  const planLines = plan ? describeSkipped(plan.skipped) : [];
  const needsBodyweight = !bodyWeight && fileExercises.some((e) => {
    const id = picks[e.key]?.exerciseId;
    const type = id ? asLoadType(byId.get(id)?.load_type) : null;
    return !picks[e.key]?.skip && (type === 'bodyweight' || type === 'assisted');
  });
  const sorted = [...fileExercises].sort((a, b) => rank(picks[a.key]) - rank(picks[b.key]));
  const count = plan?.workouts.length ?? 0;

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      {header}
      <ScrollView contentContainerStyle={styles.content}>
        <Card title={`From ${SOURCE_LABEL[parsed.source]}`}>
          <Text style={text.body}>
            {parsed.workouts.length} {parsed.workouts.length === 1 ? 'workout' : 'workouts'},{' '}
            {formatDate(first.startedAt)}
            {parsed.workouts.length > 1 ? ` to ${formatDate(last.startedAt)}` : ''}.
          </Text>
          <Text style={text.caption}>{file.name}</Text>
          {fileSkipped.length > 0 ? (
            <View style={styles.list}>
              <Text style={text.label}>LEFT OUT OF THE FILE</Text>
              {fileSkipped.map((line) => (
                <Text key={line} style={text.caption}>
                  {line}
                </Text>
              ))}
            </View>
          ) : null}
        </Card>

        <Card title="Weights">
          {parsed.unit ? (
            <Text style={text.bodyMuted}>
              Weights in this file are in {parsed.unit}.
              {parsed.unit !== profileUnit ? ` They’re converted to ${profileUnit}.` : ''}
            </Text>
          ) : (
            <>
              <Text style={text.bodyMuted}>
                Strong doesn’t say which unit it used. Pick the one Strong was set to.
              </Text>
              <View style={styles.segment}>
                {(['lb', 'kg'] as const).map((u) => (
                  <Pressable
                    key={u}
                    onPress={() => setUnit(u)}
                    style={[styles.segmentBtn, unit === u && styles.segmentOn]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: unit === u }}
                  >
                    <Text style={[styles.segmentText, unit === u && styles.segmentTextOn]}>{u}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          )}
          {needsBodyweight ? (
            <Text style={[text.caption, styles.warning]}>
              Set your bodyweight in Profile first. Without it, bodyweight sets count only the weight added, and
              assisted sets are left out.
            </Text>
          ) : null}
        </Card>

        <Card title="Exercises">
          <Text style={text.caption}>
            Tap one to change its match, or make a new exercise. Check any marked “Check”.
          </Text>
          {unmatched > 0 ? (
            <Button label={`Skip ${unmatched} without a match`} variant="secondary" onPress={skipUnmatched} />
          ) : null}
          {sorted.map((e) => {
            const pick = picks[e.key];
            const target = pick?.exerciseId ? byId.get(pick.exerciseId) : undefined;
            return (
              <View key={e.key} style={styles.exercise}>
                <Pressable
                  style={styles.exerciseMain}
                  onPress={() => setChoosingFor(e.key)}
                  accessibilityRole="button"
                  accessibilityLabel={`${e.name}, ${pick?.skip ? 'skipped' : target ? `goes to ${target.name}` : 'no match'}`}
                >
                  <Text style={text.body} numberOfLines={2}>
                    {e.name}
                  </Text>
                  <Text style={[text.caption, !pick?.skip && !target ? styles.warning : null]} numberOfLines={2}>
                    {pick?.skip
                      ? `Skipped · ${e.sets} ${e.sets === 1 ? 'set' : 'sets'}`
                      : target
                        ? `→ ${target.name}${pick.quality === 'likely' ? ' · Check' : ''} · ${e.sets} ${e.sets === 1 ? 'set' : 'sets'}`
                        : `No match · ${e.sets} ${e.sets === 1 ? 'set' : 'sets'}`}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setPick(e.key, { skip: !pick?.skip })}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={pick?.skip ? `Include ${e.name}` : `Skip ${e.name}`}
                >
                  <Text style={styles.link}>{pick?.skip ? 'Include' : 'Skip'}</Text>
                </Pressable>
              </View>
            );
          })}
        </Card>

        {planLines.length > 0 ? (
          <Card title="Won’t be imported">
            {planLines.map((line) => (
              <Text key={line} style={text.bodyMuted}>
                {line}
              </Text>
            ))}
          </Card>
        ) : null}

        {!online ? <Text style={[text.body, styles.warning]}>{OFFLINE}</Text> : null}
        <Button
          label={
            unmatched > 0
              ? `Match or skip ${unmatched} more`
              : count === 0
                ? 'Nothing to import'
                : `Import ${count} ${count === 1 ? 'workout' : 'workouts'}`
          }
          onPress={start}
          disabled={unmatched > 0 || count === 0 || !online}
          size="lg"
        />
        <Button label="Choose another file" variant="ghost" onPress={() => void chooseFile()} loading={reading} />
        {parsed.skipped.cardio ? (
          <Text style={text.caption}>Runs and other cardio are left out. Log those as activities.</Text>
        ) : null}
      </ScrollView>

      <SelectSheet
        visible={choosingFor != null}
        title="Match to"
        options={options}
        onSelect={(id) => {
          if (choosingFor) setPick(choosingFor, { exerciseId: id, quality: 'exact', skip: false });
          setChoosingFor(null);
        }}
        onClose={() => setChoosingFor(null)}
        createLabel="New exercise"
        onCreate={(q) => {
          const entry = fileExercises.find((e) => e.key === choosingFor);
          if (choosingFor) setCreatingFor({ key: choosingFor, name: q || cleanName(entry?.name ?? '') });
          setChoosingFor(null);
        }}
      />

      <CreateExerciseModal
        visible={creatingFor != null}
        initialName={creatingFor?.name ?? ''}
        busy={createExercise.isPending}
        onClose={() => setCreatingFor(null)}
        onSubmit={async (input) => {
          const key = creatingFor?.key;
          try {
            const created = await createExercise.mutateAsync(input);
            setMadeHere((prev) => [...prev, created]);
            if (key) setPick(key, { exerciseId: created.id, quality: 'exact', skip: false });
            setCreatingFor(null);
          } catch (e) {
            const err = e as { code?: string; message?: string } | null;
            Alert.alert(
              'Couldn’t add that exercise',
              err?.code === '23505' || /duplicate|unique/i.test(err?.message ?? '')
                ? 'There’s already an exercise with that name. Pick it from the list instead.'
                : 'Please try again.',
            );
          }
        }}
      />
    </SafeAreaView>
  );
}

/** Unmatched first, then guesses to check, then the sure ones. */
function rank(pick: Pick | undefined): number {
  if (!pick || pick.skip) return 3;
  if (!pick.exerciseId) return 0;
  return pick.quality === 'likely' ? 1 : 2;
}

/** A name for a new exercise: the file's name, within the 80 characters allowed. */
function cleanName(name: string): string {
  return name.trim().slice(0, 80);
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
  list: { gap: spacing.xs },
  warning: { color: colors.warning },
  bar: { height: 8, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  barFill: { height: 8, backgroundColor: colors.primary },
  exercise: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  exerciseMain: { flex: 1, gap: 2 },
  link: { color: colors.primary, fontWeight: '700', fontSize: 15 },
  segment: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    overflow: 'hidden',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  segmentBtn: {
    minWidth: 56,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  segmentOn: { backgroundColor: colors.primary },
  segmentText: { color: colors.textMuted, fontWeight: '700' },
  segmentTextOn: { color: colors.onPrimary },
});

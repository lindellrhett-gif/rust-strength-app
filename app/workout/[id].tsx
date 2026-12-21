import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, EmptyState, LoadingView } from '@/components';
import { EditSetSheet } from '@/components/EditSetSheet';
import { WorkoutPhotoCard } from '@/components/WorkoutPhotoCard';
import { CoachHeaderButton } from '@/components/coach/CoachCards';
import { RestTimerBar } from '@/components/RestTimerBar';
import { SaveTemplateModal } from '@/components/SaveTemplateModal';
import { WorkoutTimer } from '@/components/WorkoutTimer';
import { useProfile } from '@/data/profile';
import { useAdvanceProgramOnFinish, useProgram } from '@/data/programs';
import { useDeleteSet, useSetsForWorkout, useUpdateSet } from '@/data/sets';
import {
  useRemoveWorkoutExercise,
  useSaveWorkoutAsTemplate,
  useWorkoutExercises,
} from '@/data/templates';
import { useDeleteWorkout, useEndWorkout, useWorkout } from '@/data/workouts';
import { reviewReasons } from '@/domain/finishCheck';
import { type GroupableSet } from '@/domain/grouping';
import { formatHold, formatSetLoad } from '@/domain/loadType';
import {
  buildWorkoutBlocks,
  nextUpBlock,
  planProgress,
  type WorkoutBlock,
} from '@/domain/templates';
import { trimWeight } from '@/lib/format';
import { useRestTimer } from '@/providers/RestTimerProvider';
import { colors, rpeColor } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

export default function WorkoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const workout = useWorkout(id);
  const sets = useSetsForWorkout(id);
  const slots = useWorkoutExercises(id);
  const profile = useProfile();
  const endWorkout = useEndWorkout();
  const advanceProgram = useAdvanceProgramOnFinish();
  // Kept loaded, so Finish has the program to move on, even on a cold start.
  useProgram();
  const cancelWorkout = useDeleteWorkout();
  const deleteSet = useDeleteSet(id!);
  const updateSet = useUpdateSet(id!);
  const removeSlot = useRemoveWorkoutExercise(id!);
  const saveAsTemplate = useSaveWorkoutAsTemplate();
  const restTimer = useRestTimer();

  const [showSave, setShowSave] = useState(false);
  // The set open in the edit sheet, and a count of openings (EditSetSheet).
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  const [openings, setOpenings] = useState(0);

  const unit = profile.data?.unit ?? 'lb';

  const groupable: GroupableSet[] = useMemo(
    () =>
      (sets.data ?? []).map((s) => ({
        id: s.id,
        exerciseId: s.exercise_id,
        exerciseName: s.exercise?.name ?? 'Exercise',
        weight: s.weight,
        reps: s.reps,
        rpe: s.rpe,
        isWarmup: s.is_warmup,
        isBodyweight: s.is_bodyweight,
        assistWeight: s.assist_weight ?? null,
        addedWeight: s.added_weight ?? null,
        durationSeconds: s.duration_seconds ?? null,
        e1rm: s.e1rm,
        orderIndex: s.order_index,
      })),
    [sets.data],
  );

  const blocks = useMemo(
    () => buildWorkoutBlocks(slots.data ?? [], groupable),
    [slots.data, groupable],
  );
  const progress = useMemo(() => planProgress(blocks), [blocks]);
  const upNext = useMemo(() => nextUpBlock(blocks), [blocks]);

  if (workout.isLoading) return <LoadingView />;
  if (!workout.data) {
    // An error means the workout could not be reached, not that it is gone.
    return workout.isError ? (
      <View style={styles.problem}>
        <EmptyState
          title="Couldn't load this workout"
          message="Check your connection. Your sets are safe."
        />
        <Button
          label={workout.isFetching ? 'Trying…' : 'Try again'}
          onPress={() => workout.refetch()}
          disabled={workout.isFetching}
        />
      </View>
    ) : (
      <EmptyState title="Workout not found" message="It may have been cancelled on another device." />
    );
  }

  const inProgress = !workout.data.ended_at;
  const volume = blocks.reduce((sum, b) => sum + b.volume, 0);
  const workingCount = groupable.filter((s) => !s.isWarmup).length;
  const hasSets = groupable.length > 0;

  const addSetFor = (exerciseId?: string) =>
    router.push({
      pathname: '/set/new',
      params: exerciseId ? { workoutId: id, exerciseId } : { workoutId: id },
    });

  const finish = () => {
    const unfinished = progress.target > 0 && !progress.complete;
    Alert.alert(
      'Finish workout?',
      unfinished
        ? `You've done ${progress.done} of ${progress.target} planned sets.`
        : 'You can still view it in your history afterwards.',
      [
        { text: 'Keep going', style: 'cancel' },
        {
          text: 'Finish',
          onPress: async () => {
            // A rest still counting down would otherwise buzz, and send its
            // notification, after the session is already over.
            restTimer.stop();
            endWorkout.end(id!);
            // Review only when something looks off (a forgotten Finish, a set
            // far from the others); otherwise straight to the summary, which
            // has Edit workout for anything else (src/domain/finishCheck.ts).
            const reasons = reviewReasons(
              workout.data!.started_at,
              new Date().toISOString(),
              groupable,
              unit,
            );
            // A program session moves the program on, with next time's
            // weights from the sets logged (src/domain/programs). The
            // review counts it again if it corrects a set.
            advanceProgram(id!);
            router.replace(
              reasons.length > 0
                ? { pathname: '/workout/review', params: { id, from: 'finish' } }
                : { pathname: '/workout/summary', params: { id } },
            );
          },
        },
      ],
    );
  };

  /**
   * Started by mistake? Delete it outright rather than ending it, so it never
   * reaches history and cannot skew streaks or totals. Sets cascade with it.
   */
  const cancel = () => {
    const warning = hasSets
      ? `This deletes the session and all ${workingCount} set${workingCount === 1 ? '' : 's'} in it. It won't appear in your history.`
      : "This session won't appear in your history.";
    Alert.alert('Cancel this workout?', warning, [
      { text: 'Keep workout', style: 'cancel' },
      {
        text: 'Delete it',
        style: 'destructive',
        onPress: async () => {
          restTimer.stop();
          await cancelWorkout.mutateAsync(id!);
          router.replace('/(tabs)');
        },
      },
    ]);
  };

  /** Delete a finished workout from history, and everything logged in it. */
  const deleteFromHistory = () => {
    Alert.alert(
      'Delete this workout?',
      `This removes it and all ${workingCount} set${workingCount === 1 ? '' : 's'} in it from your history. They will no longer count toward your stats, records, streak or weight suggestions. This cannot be undone.`,
      [
        { text: 'Keep it', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            cancelWorkout.mutate(id!, {
              onSuccess: () => router.back(),
              onError: (e) =>
                Alert.alert('Could not delete', e instanceof Error ? e.message : 'Please try again.'),
            }),
        },
      ],
    );
  };

  const openSet = (setId: string, title: string) => {
    setOpenings((n) => n + 1);
    setEditing({ id: setId, title });
  };
  const editingSet = editing ? ((sets.data ?? []).find((s) => s.id === editing.id) ?? null) : null;

  const confirmDelete = () => {
    const set = editingSet;
    if (!set) return;
    Alert.alert('Delete set?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          setEditing(null);
          deleteSet.remove(set);
        },
      },
    ]);
  };

  const confirmRemoveSlot = (block: WorkoutBlock) => {
    const slot = (slots.data ?? []).find((s) => s.exerciseId === block.exerciseId);
    if (!slot) return;
    Alert.alert('Remove from this workout?', `${block.exerciseName} — sets you logged stay.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeSlot.mutate(slot.id) },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <Stack.Screen
        options={{
          title: inProgress ? 'Active workout' : 'Workout',
          // Mid-workout, the coach is a tap away; once it's done, Share.
          headerRight: inProgress
            ? () => <CoachHeaderButton inStack />
            : hasSets
              ? () => (
                  <Pressable
                    onPress={() => router.push(`/share/workout/${id}`)}
                    accessibilityRole="button"
                    accessibilityLabel="Share workout card"
                    hitSlop={12}
                  >
                    <Text style={styles.headerButton}>Share</Text>
                  </Pressable>
                )
              : undefined,
        }}
      />

      <View style={styles.summary}>
        <WorkoutTimer
          startedAt={workout.data.started_at}
          endedAt={workout.data.ended_at}
          label={inProgress ? 'elapsed' : 'total time'}
        />
        <View>
          <Text style={text.stat}>{trimWeight(volume)}</Text>
          <Text style={text.caption}>{unit} volume</Text>
        </View>
        <View>
          <Text style={text.stat}>
            {progress.target > 0 ? `${progress.done}/${progress.target}` : workingCount}
          </Text>
          <Text style={text.caption}>{progress.target > 0 ? 'planned sets' : 'working sets'}</Text>
        </View>
      </View>

      {inProgress ? (
        <View style={styles.restWrap}>
          <RestTimerBar />
        </View>
      ) : null}

      {inProgress && upNext ? (
        <Pressable style={styles.upNext} onPress={() => addSetFor(upNext.exerciseId)}>
          <View style={styles.upNextText}>
            <Text style={text.label}>UP NEXT</Text>
            <Text style={text.heading}>{upNext.exerciseName}</Text>
            <Text style={text.caption}>
              {upNext.workingSets}/{upNext.targetSets} sets
              {upNext.targetRepLow != null
                ? ` · ${upNext.targetRepLow}–${upNext.targetRepHigh} reps`
                : ''}
              {upNext.suggestedWeight != null && upNext.workingSets === 0
                ? ` · try ${trimWeight(upNext.suggestedWeight)} ${unit}`
                : ''}
            </Text>
          </View>
          <Text style={styles.upNextGo}>Log ›</Text>
        </Pressable>
      ) : null}

      <ScrollView contentContainerStyle={styles.list}>
        {blocks.length === 0 ? (
          <Text style={[text.bodyMuted, styles.empty]}>
            {sets.isLoading || slots.isLoading
              ? ''
              : 'Nothing here yet. Add a set, or start from a preset next time.'}
          </Text>
        ) : (
          blocks.map((b) => (
            <ExerciseBlock
              key={b.key}
              block={b}
              unit={unit}
              inProgress={inProgress}
              onOpenSet={openSet}
              onAddSet={() => addSetFor(b.exerciseId)}
              onRemoveSlot={() => confirmRemoveSlot(b)}
            />
          ))
        )}
        {/* A finished workout can have a photo, for the friends feed. */}
        {!inProgress && id ? <WorkoutPhotoCard workoutId={id} /> : null}
      </ScrollView>

      <View style={styles.footer}>
        {inProgress ? (
          <>
            <Button label="+ Add exercise or set" size="lg" onPress={() => addSetFor()} />
            <View style={styles.footerRow}>
              <Button
                label="Cancel workout"
                variant="danger"
                onPress={cancel}
                loading={cancelWorkout.isPending}
                style={styles.footerBtn}
              />
              <Button
                label="Finish"
                variant="secondary"
                onPress={finish}
                loading={endWorkout.isPending}
                style={styles.footerBtn}
              />
            </View>
          </>
        ) : (
          <>
            <View style={styles.footerRow}>
              <Button
                label="Edit workout"
                variant="secondary"
                onPress={() => router.push({ pathname: '/workout/review', params: { id } })}
                style={styles.footerBtn}
              />
              <Button
                label="Save as preset"
                variant="secondary"
                onPress={() => setShowSave(true)}
                disabled={!hasSets}
                style={styles.footerBtn}
              />
            </View>
            <Button
              label="Delete workout"
              variant="danger"
              onPress={deleteFromHistory}
              loading={cancelWorkout.isPending}
            />
          </>
        )}
      </View>

      <EditSetSheet
        set={inProgress ? editingSet : null}
        openKey={openings}
        title={editing?.title ?? ''}
        unit={unit}
        onSave={(patch) => {
          if (editingSet) updateSet.update(editingSet, patch);
        }}
        onDelete={confirmDelete}
        onClose={() => setEditing(null)}
      />

      <SaveTemplateModal
        visible={showSave}
        busy={saveAsTemplate.isPending}
        exerciseNames={blocks.filter((b) => b.sets.length > 0).map((b) => b.exerciseName)}
        onClose={() => setShowSave(false)}
        onSubmit={async (name) => {
          try {
            await saveAsTemplate.mutateAsync({ workoutId: id!, name });
            setShowSave(false);
            Alert.alert('Preset saved', `"${name}" is ready to plan or start from.`);
          } catch (e) {
            Alert.alert('Could not save', e instanceof Error ? e.message : 'Please try again.');
          }
        }}
      />
    </SafeAreaView>
  );
}

function ExerciseBlock({
  block,
  unit,
  inProgress,
  onOpenSet,
  onAddSet,
  onRemoveSlot,
}: {
  block: WorkoutBlock;
  unit: string;
  inProgress: boolean;
  /** Tap a set mid-workout to fix or delete it. */
  onOpenSet: (id: string, title: string) => void;
  onAddSet: () => void;
  onRemoveSlot: () => void;
}) {
  // Warmups are labelled "W"; working sets numbered 1..n within the block.
  const rows = block.sets.map((set, i) => ({
    set,
    badge: set.isWarmup
      ? 'W'
      : String(block.sets.slice(0, i + 1).filter((x) => !x.isWarmup).length),
  }));

  const empty = block.sets.length === 0;

  return (
    <View style={[styles.card, block.complete && styles.cardComplete]}>
      <Pressable
        onLongPress={() => inProgress && block.planned && onRemoveSlot()}
        style={styles.cardHead}
      >
        <View style={styles.cardTitle}>
          <Text style={text.heading}>{block.exerciseName}</Text>
          {!block.planned && block.sets.length > 0 ? (
            <Text style={styles.adhocTag}>added</Text>
          ) : null}
        </View>
        <Text style={[text.caption, block.complete && styles.completeText]}>
          {block.targetSets != null
            ? `${block.workingSets}/${block.targetSets}${block.complete ? ' ✓' : ''}`
            : `${block.workingSets} set${block.workingSets === 1 ? '' : 's'}`}
        </Text>
      </Pressable>

      {empty ? (
        <Pressable style={styles.emptySlot} onPress={onAddSet} disabled={!inProgress}>
          <Text style={text.bodyMuted}>
            {block.targetRepLow != null
              ? `${block.targetSets} × ${block.targetRepLow}–${block.targetRepHigh} reps`
              : 'No sets yet'}
            {block.suggestedWeight != null
              ? ` · try ${trimWeight(block.suggestedWeight)} ${unit}`
              : ''}
          </Text>
          {inProgress ? <Text style={styles.emptySlotGo}>Log first set ›</Text> : null}
        </Pressable>
      ) : (
        rows.map(({ set: s, badge }) => (
          <Pressable
            key={s.id}
            onPress={() => onOpenSet(s.id, `${badge === 'W' ? 'Warmup' : `Set ${badge}`} · ${block.exerciseName}`)}
            disabled={!inProgress}
            accessibilityRole={inProgress ? 'button' : undefined}
            accessibilityHint={inProgress ? 'Opens this set to fix or delete it' : undefined}
            style={({ pressed }) => [styles.setRow, pressed && styles.setRowPressed]}
          >
            <Text style={styles.setNum}>{badge}</Text>
            {s.durationSeconds != null ? (
              <Text style={styles.setMain}>
                {formatHold(s.durationSeconds)}
                <Text style={text.bodyMuted}>{'  hold'}</Text>
                {s.weight > 0 ? (
                  <Text style={text.caption}>{`  + ${trimWeight(s.weight)} ${unit}`}</Text>
                ) : null}
              </Text>
            ) : (
            <Text style={styles.setMain}>
              {formatSetLoad(s, unit)}
              {s.isBodyweight && s.weight > 0 ? (
                <Text style={text.caption}>{`  (${trimWeight(s.weight)})`}</Text>
              ) : null}
              <Text style={text.bodyMuted}>{'   ×   '}</Text>
              {s.reps}
            </Text>
            )}
            {s.rpe != null ? (
              <View style={[styles.rpe, { borderColor: rpeColor(s.rpe) }]}>
                <Text style={[styles.rpeText, { color: rpeColor(s.rpe) }]}>{s.rpe}</Text>
              </View>
            ) : (
              <View style={styles.rpeSpacer} />
            )}
          </Pressable>
        ))
      )}

      {!empty ? (
        <View style={styles.cardFoot}>
          <Text style={text.caption}>
            {trimWeight(block.volume)} {unit} volume
          </Text>
          <View style={styles.footActions}>
            {block.bestE1rm != null ? (
              <Text style={text.caption}>e1RM {trimWeight(block.bestE1rm)}</Text>
            ) : null}
            {inProgress ? (
              <Pressable onPress={onAddSet} hitSlop={8}>
                <Text style={styles.addMore}>+ set</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  problem: { flex: 1, justifyContent: 'center', padding: spacing.lg, gap: spacing.lg },
  summary: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  restWrap: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  upNext: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: spacing.lg,
    marginTop: spacing.lg,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  upNextText: { gap: 2, flexShrink: 1 },
  upNextGo: { color: colors.primary, fontWeight: '800', fontSize: 15 },
  list: { padding: spacing.lg, gap: spacing.md },
  empty: { textAlign: 'center', marginTop: spacing.xl },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  cardComplete: { borderColor: colors.success },
  cardHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  cardTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  adhocTag: {
    color: colors.textFaint,
    fontSize: 11,
    fontWeight: '700',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 1,
  },
  completeText: { color: colors.success, fontWeight: '700' },
  emptySlot: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.md,
    gap: spacing.xs,
  },
  emptySlotGo: { color: colors.primary, fontWeight: '700', fontSize: 14 },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  setRowPressed: { backgroundColor: colors.surfaceRaised },
  setNum: { width: 22, color: colors.textFaint, fontSize: 13, fontWeight: '700' },
  setMain: { flex: 1, color: colors.text, fontSize: 18, fontWeight: '700' },
  rpe: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingVertical: 2,
    paddingHorizontal: spacing.sm,
    minWidth: 38,
    alignItems: 'center',
  },
  rpeText: { fontSize: 12, fontWeight: '700' },
  rpeSpacer: { minWidth: 38 },
  cardFoot: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  addMore: { color: colors.primary, fontWeight: '700', fontSize: 14 },
  footer: {
    padding: spacing.lg,
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footerRow: { flexDirection: 'row', gap: spacing.sm },
  footerBtn: { flex: 1 },
  headerButton: { color: colors.primary, fontSize: 17, fontWeight: '600' },
});

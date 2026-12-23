import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Keyboard, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Button, Card } from '@/components';
import { CreateExerciseModal } from '@/components/CreateExerciseModal';
import { CreateMachineModal } from '@/components/CreateMachineModal';
import { HoldTimer } from '@/components/HoldTimer';
import { NumberStepper } from '@/components/NumberStepper';
import { PlateSheet } from '@/components/PlateSheet';
import { RestTimerBar } from '@/components/RestTimerBar';
import { RpeSelector } from '@/components/RpeSelector';
import { SelectSheet, type Option } from '@/components/SelectSheet';
import { WarmupHelper } from '@/components/WarmupHelper';
import { keyboardAware } from '@/components/keyboard';
import { useConvertToAssisted, useCreateExercise, useExercises } from '@/data/exercises';
import { useCreateMachine, useMachines } from '@/data/machines';
import { bodyWeightPatch, useProfile, useUpdateProfile } from '@/data/profile';
import {
  useAddSet,
  useExerciseHistory,
  useMachineSetHistory,
  useRecentExerciseIds,
  useSetsForWorkout,
} from '@/data/sets';
import { useProgramTarget } from '@/data/programs';
import { useWorkoutExercises } from '@/data/templates';
import { parseInlineNumber } from '@/domain/inlineEdit';
import { isLoadable } from '@/domain/plates';
import {
  asLoadType,
  assistProblem,
  assistedLoad,
  bodyweightLoad,
  exerciseSublabel,
  formatHold,
  formatSetSummary,
  looksAssisted,
} from '@/domain/loadType';
import { lastSession, type LastSession } from '@/domain/lastSession';
import { loggedSetDetail, upcomingSetDetail } from '@/domain/restActivity';
import { historyForMachine } from '@/domain/machines';
import {
  MAX_REPS,
  recommendAssisted,
  recommendDuration,
  recommendNextWeight,
  recommendReps,
  recommendWithProgram,
  repRangeOrDefault,
  type LoggedSet,
} from '@/domain/recommender';
import { roundToIncrement } from '@/domain/rounding';
import { carriedRpe, nextOrderIndex, saveBlocker } from '@/domain/setEntry';
import { coachQuestion, explainSuggestion, suggestionLabel, WHY_LABEL, type WhyInput } from '@/domain/suggestionWhy';
import { freeWeightKind, warmupRamp, type WarmupStep } from '@/domain/warmup';
import { formatDate, todayLocal, toLocalDateString } from '@/lib/dates';
import { trimWeight } from '@/lib/format';
import { usePlateSetup } from '@/lib/plateSetup';
import { useAuth } from '@/providers/AuthProvider';
import { useRestTimer } from '@/providers/RestTimerProvider';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

export default function NewSet() {
  const { workoutId, exerciseId: presetExerciseId } = useLocalSearchParams<{
    workoutId: string;
    exerciseId?: string;
  }>();
  const router = useRouter();

  const exercises = useExercises();
  const machines = useMachines();
  const profile = useProfile();
  const existingSets = useSetsForWorkout(workoutId);
  const recentExercises = useRecentExerciseIds();
  const slots = useWorkoutExercises(workoutId);
  const machineSets = useMachineSetHistory();
  const createExercise = useCreateExercise();
  const { userId } = useAuth();
  const createMachine = useCreateMachine();
  const addSet = useAddSet();
  const restTimer = useRestTimer();

  const [exerciseId, setExerciseId] = useState<string | null>(presetExerciseId ?? null);
  // The machine chosen here. Until one is, the exercise's last machine is used.
  const [pickedMachineId, setPickedMachineId] = useState<string | null>(null);
  const [machineTouched, setMachineTouched] = useState(false);
  const [weight, setWeight] = useState(0);
  const [weightTouched, setWeightTouched] = useState(false);
  // Assisted exercises: the assistance on the machine.
  const [assist, setAssist] = useState(0);
  const [assistTouched, setAssistTouched] = useState(false);
  // Bodyweight exercises: anything added on top, like a vest or dip belt.
  const [added, setAdded] = useState(0);
  const [addedTouched, setAddedTouched] = useState(false);
  // Timed exercises: the hold, in seconds.
  const [hold, setHold] = useState(0);
  const [holdTouched, setHoldTouched] = useState(false);
  const [reps, setReps] = useState(8);
  const [repsTouched, setRepsTouched] = useState(false);
  const [rpe, setRpe] = useState<number | null>(null);
  const [isWarmup, setIsWarmup] = useState(false);
  const [isBodyweight, setIsBodyweight] = useState(false);
  // The suggestion card opens folded: just the suggested set.
  const [showDetails, setShowDetails] = useState(false);
  const [showWhy, setShowWhy] = useState(false);
  const [showPlates, setShowPlates] = useState(false);

  const [showExercisePicker, setShowExercisePicker] = useState(false);
  const [showMachinePicker, setShowMachinePicker] = useState(false);
  const [showCreateExercise, setShowCreateExercise] = useState(false);
  const [showCreateMachine, setShowCreateMachine] = useState(false);
  const [pendingName, setPendingName] = useState('');

  const exercise = exercises.data?.find((e) => e.id === exerciseId) ?? null;
  const loadType = asLoadType(exercise?.load_type);
  // One of the user's own exercises, named like an assisted machine but set
  // up as Weights: the assistance typed is read as weight lifted, so a hard
  // set brings it down. Offer to fix the type and the sets already logged.
  const offerAssisted =
    loadType === 'weighted' && exercise != null && exercise.user_id === userId && looksAssisted(exercise.name);
  const history = useExerciseHistory(exerciseId ?? undefined);

  // Default to the machine this exercise was last done on, so its own history
  // and any learned conversion apply without a tap.
  const lastMachineId = useMemo(() => {
    const known = new Set((machines.data ?? []).map((m) => m.id));
    const newest = (history.data ?? []).find((s) => !s.isWarmup && s.machineId && known.has(s.machineId));
    return newest?.machineId ?? null;
  }, [history.data, machines.data]);
  const machineId = machineTouched ? pickedMachineId : lastMachineId;
  const machine = machines.data?.find((m) => m.id === machineId) ?? null;
  const machineLabel = (id: string) => machines.data?.find((m) => m.id === id)?.label ?? 'another machine';
  const unit = profile.data?.unit ?? 'lb';
  // Barbell and dumbbell lifts get the plate button and the warm-up helper.
  const freeWeight = loadType === 'weighted' && exercise ? freeWeightKind(exercise.equipment, exercise.name) : null;
  const plateSetup = usePlateSetup(unit);
  const increment = machine?.increment ?? 5;
  // Plates and vests come in smaller steps than a weight stack.
  const addedStep = unit === 'kg' ? 2.5 : 5;
  // A preset's rep range for this exercise wins over the one in Profile:
  // calf raises planned at 10–15 are suggested a weight for 10–15.
  const slot = (slots.data ?? []).find((s) => s.exerciseId === exerciseId) ?? null;
  const [repLow, repHigh] = repRangeOrDefault(
    slot?.targetRepLow ?? profile.data?.target_rep_low ?? 6,
    slot?.targetRepHigh ?? profile.data?.target_rep_high ?? 8,
  );
  const rangeFromPreset = slot != null;
  // In the program's session, the program sets this exercise's weight
  // (src/data/programs.ts), and its rest.
  const programTarget = useProgramTarget(workoutId, loadType === 'weighted' ? exerciseId : null);

  const bodyWeight = profile.data?.body_weight ?? null;

  /** Load the user's bodyweight into the weight field (or clear it again). */
  const toggleBodyweight = () => {
    if (isBodyweight) {
      setIsBodyweight(false);
      setWeightTouched(false);
      return;
    }
    if (bodyWeight == null) return;
    setIsBodyweight(true);
    setWeightTouched(true);
    setWeight(bodyWeight);
  };

  const priorWorkingForExercise = (existingSets.data ?? []).filter(
    (s) => s.exercise_id === exerciseId && !s.is_warmup,
  ).length;
  const isFirstWorkingSet = priorWorkingForExercise === 0;

  // Bodyweight and timed: start from whatever was added last time (0 if never).
  const lastAdded = useMemo(() => {
    const newest = (history.data ?? []).find((s) => !s.isWarmup && s.addedWeight != null);
    return newest?.addedWeight ?? 0;
  }, [history.data]);
  const displayAdded = addedTouched ? added : lastAdded;

  // History in the units of the machine in use: its own sets, plus sets on
  // other machines scaled by what has been learned about how they compare.
  const onMachine = useMemo(
    () =>
      history.data ? historyForMachine(history.data, machineId, machineSets.data ?? []) : null,
    [history.data, machineId, machineSets.data],
  );

  // This exercise's working sets so far in this workout, as this phone has them.
  const sessionSets = useMemo(
    (): LoggedSet[] =>
      (existingSets.data ?? [])
        .filter((s) => s.exercise_id === exerciseId && !s.is_warmup)
        .sort((a, b) => a.order_index - b.order_index)
        .map((s) => ({
          weight: s.weight,
          reps: s.reps,
          rpe: s.rpe,
          isWarmup: false,
          machineId: s.machine_id,
          performedAt: s.performed_at,
        })),
    [existingSets.data, exerciseId],
  );

  const weightedRec = useMemo(() => {
    if (!exerciseId || loadType !== 'weighted') return null;
    if (programTarget) {
      // The program's weight stands without history (offline, or a lift never done).
      return recommendWithProgram({
        history: onMachine?.history ?? [],
        targetRepLow: programTarget.repLow,
        targetRepHigh: programTarget.repHigh,
        // A program's weights are on 5 lb or 2.5 kg steps; a machine's own step wins.
        increment: machine?.increment ?? (unit === 'kg' ? 2.5 : 5),
        currentMachineId: machineId,
        isFirstWorkingSet,
        program: programTarget,
        sessionSets,
      });
    }
    if (!onMachine) return null;
    return recommendNextWeight({
      history: onMachine.history,
      targetRepLow: repLow,
      targetRepHigh: repHigh,
      increment,
      currentMachineId: machineId,
      isFirstWorkingSet,
    });
  }, [
    exerciseId,
    onMachine,
    loadType,
    repLow,
    repHigh,
    increment,
    machineId,
    isFirstWorkingSet,
    programTarget,
    machine?.increment,
    unit,
    sessionSets,
  ]);

  // What to say about machines under the suggestion.
  const machineNotes = useMemo(() => {
    if (!onMachine || loadType !== 'weighted' || !machine) return [] as string[];
    const notes = onMachine.conversions.map(
      (c) =>
        `Includes your sets on ${machineLabel(c.machineId)}, scaled ×${trimWeight(c.ratio)} (learned from ${c.pairs} session${c.pairs === 1 ? '' : 's'}).`,
    );
    if (onMachine.usedUnrecorded) notes.push('Based on earlier sets with no machine recorded.');
    return notes;
    // machineLabel reads machines.data, which is in the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onMachine, loadType, machine, machines.data]);
  const firstTimeOnMachine =
    loadType === 'weighted' &&
    machine != null &&
    onMachine != null &&
    onMachine.history.length === 0 &&
    onMachine.unmatched.length > 0;

  const assistedRec = useMemo(() => {
    if (!exerciseId || !history.data || loadType !== 'assisted') return null;
    return recommendAssisted({
      history: history.data,
      bodyWeight: bodyWeight ?? 0,
      targetRepLow: repLow,
      targetRepHigh: repHigh,
      increment,
      currentMachineId: machineId,
      isFirstWorkingSet,
    });
  }, [
    exerciseId,
    history.data,
    loadType,
    bodyWeight,
    repLow,
    repHigh,
    increment,
    machineId,
    isFirstWorkingSet,
  ]);

  const repsRec = useMemo(() => {
    if (!exerciseId || !history.data || loadType !== 'bodyweight') return null;
    return recommendReps({
      history: history.data.map((s) => ({
        reps: s.reps,
        rpe: s.rpe,
        isWarmup: s.isWarmup,
        addedWeight: s.addedWeight ?? null,
        performedAt: s.performedAt,
      })),
      addedWeight: displayAdded,
    });
  }, [exerciseId, history.data, loadType, displayAdded]);

  const holdRec = useMemo(() => {
    if (!exerciseId || !history.data || loadType !== 'timed') return null;
    return recommendDuration({
      history: history.data.map((s) => ({
        seconds: s.durationSeconds ?? 0,
        rpe: s.rpe,
        isWarmup: s.isWarmup,
        addedWeight: s.addedWeight ?? null,
        performedAt: s.performedAt,
      })),
      addedWeight: displayAdded,
    });
  }, [exerciseId, history.data, loadType, displayAdded]);

  // Every set from the last session of this exercise, the best one picked out.
  const last = useMemo(
    () => (history.data ? lastSession(history.data, workoutId, loadType) : null),
    [history.data, workoutId, loadType],
  );

  // Each field shows the suggestion until the user edits it themselves.
  const suggestedWeight = weightedRec?.suggestedWeight ?? null;
  const displayWeight = !weightTouched && suggestedWeight != null ? suggestedWeight : weight;
  const suggestedAssist = assistedRec?.suggestedAssist ?? null;
  const displayAssist = !assistTouched && suggestedAssist != null ? suggestedAssist : assist;
  const suggestedReps = repsRec?.suggestedReps ?? null;
  const displayReps =
    loadType === 'bodyweight' && !repsTouched && suggestedReps != null ? suggestedReps : reps;

  const suggestedHold = holdRec?.suggestedSeconds ?? null;
  const displayHold = !holdTouched && suggestedHold != null ? suggestedHold : hold;

  const assistError = loadType === 'assisted' ? assistProblem(bodyWeight, displayAssist) : null;

  // "Why this weight?": the suggestion in the user's own sets, and a way to
  // ask the coach about it (the coach screen keeps its own Pro and consent gates).
  const whyInput = useMemo((): WhyInput | null => {
    if (loadType === 'weighted' && weightedRec) return { kind: 'weighted', rec: weightedRec };
    if (loadType === 'assisted' && assistedRec && bodyWeight != null) return { kind: 'assisted', rec: assistedRec };
    if (loadType === 'bodyweight' && repsRec) return { kind: 'reps', rec: repsRec, addedWeight: displayAdded };
    if (loadType === 'timed' && holdRec) return { kind: 'hold', rec: holdRec, addedWeight: displayAdded };
    return null;
  }, [loadType, weightedRec, assistedRec, bodyWeight, repsRec, holdRec, displayAdded]);
  const whyLines = useMemo(
    () =>
      whyInput && !history.isLoading
        ? explainSuggestion(whyInput, { unit, formatDay: sessionDay, machineLabel, rangeFromPreset })
        : [],
    // machineLabel reads machines.data, which is in the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [whyInput, history.isLoading, unit, machines.data, rangeFromPreset],
  );
  const askCoach = () => {
    const label = whyInput ? suggestionLabel(whyInput, unit) : null;
    if (!label || !exercise) return;
    // Only fills the coach's message box; nothing is sent until the user taps send.
    router.push({ pathname: '/coach', params: { ask: coachQuestion(exercise.name, label) } });
  };

  // Warm-ups before the first working set of a barbell or dumbbell lift,
  // ramping up to the weight in the field.
  const warmupSteps = useMemo(
    () =>
      freeWeight && existingSets.data && isFirstWorkingSet && !isWarmup && displayWeight > 0
        ? warmupRamp({ working: displayWeight, kind: freeWeight, unit, setup: plateSetup, increment })
        : [],
    [freeWeight, existingSets.data, isFirstWorkingSet, isWarmup, displayWeight, unit, plateSetup, increment],
  );
  const warmupLogged = (step: WarmupStep) =>
    (existingSets.data ?? []).some(
      (s) => s.exercise_id === exerciseId && s.is_warmup && Math.abs(s.weight - step.weight) < 0.01 && s.reps === step.reps,
    );

  const setsToConvert = (history.data ?? []).filter(
    (s) => s.assistWeight == null && s.addedWeight == null && s.durationSeconds == null,
  ).length;

  // While resting, the Lock Screen shows the set this screen is lined up for:
  // the next one of this exercise, or of another exercise opened mid-rest.
  const { setNext } = restTimer;
  const resting = restTimer.running || restTimer.finished;
  const leaving = useRef(false);
  const upcoming = exercise
    ? upcomingSetDetail({
        loadType,
        unit,
        weight: displayWeight,
        assist: displayAssist,
        added: displayAdded,
        reps: displayReps,
        holdSeconds: displayHold,
        repLow,
        repHigh,
      })
    : null;
  useEffect(() => {
    if (!resting || !exercise || !upcoming || leaving.current) return;
    setNext({ exercise: exercise.name, kind: 'next', detail: upcoming });
  }, [resting, exercise, upcoming, setNext]);

  const resetInputs = () => {
    setWeightTouched(false);
    setAssistTouched(false);
    setAddedTouched(false);
    setRepsTouched(false);
    setHoldTouched(false);
    setHold(0);
  };


  const pickExercise = (id: string) => {
    setExerciseId(id);
    setShowExercisePicker(false);
    // Back to "the machine this exercise was last done on".
    setMachineTouched(false);
    setPickedMachineId(null);
    resetInputs();
    setIsBodyweight(false);
    if (reps === 8) setReps(Math.round((repLow + repHigh) / 2));
  };

  const pickMachine = (id: string) => {
    setMachineTouched(true);
    setPickedMachineId(id === NO_MACHINE ? null : id);
    setShowMachinePicker(false);
    setWeightTouched(false);
    setAssistTouched(false);
  };

  const loadOk =
    loadType === 'weighted'
      ? displayWeight > 0
      : loadType === 'assisted'
        ? assistError == null
        : loadType === 'timed'
          ? displayHold > 0
          : true;
  // The RPE picked here, or else the last working set of this exercise in this
  // workout: the next set usually feels about the same (src/domain/setEntry.ts).
  const lastRpe = carriedRpe(existingSets.data ?? [], exerciseId);
  const displayRpe = rpe ?? lastRpe;
  const blocker = saveBlocker({
    hasExercise: !!exerciseId,
    loadType,
    loadOk,
    assistError,
    reps: displayReps,
    rpe: displayRpe,
    isWarmup,
  });
  const canSave = blocker == null;

  const save = (thenAddAnother: boolean) => {
    if (!canSave || !workoutId || !exerciseId) return;

    // `weight` is always the load actually moved, so volume, records and e1RM
    // work the same for every type. What was typed is kept alongside it.
    const load = (() => {
      switch (loadType) {
        case 'assisted':
          return {
            weight: assistedLoad(bodyWeight ?? 0, displayAssist),
            isBodyweight: true,
            assistWeight: displayAssist,
            addedWeight: null,
          };
        case 'timed':
          // A hold lifts nothing, so only weight added on top is stored.
          return {
            weight: bodyweightLoad(null, displayAdded),
            isBodyweight: true,
            assistWeight: null,
            addedWeight: displayAdded,
            durationSeconds: displayHold,
          };
        case 'bodyweight':
          return {
            weight: bodyweightLoad(bodyWeight, displayAdded),
            isBodyweight: true,
            assistWeight: null,
            addedWeight: displayAdded,
          };
        default:
          return {
            // A barbell weight the plates make exactly (102.5 kg with 1.25s,
            // say, picked in the plate sheet) is what was on the bar; anything
            // else lands on the machine's step as before.
            weight:
              freeWeight === 'barbell' && isLoadable(displayWeight, plateSetup)
                ? displayWeight
                : roundToIncrement(displayWeight, increment),
            isBodyweight,
            assistWeight: null,
            addedWeight: null,
          };
      }
    })();

    // Synchronous: the set goes into the cache now and reaches the server when
    // there is a connection. Waiting on the network here would leave the button
    // spinning in a gym with no signal, which is where this is used most.
    addSet.add({
      workoutId,
      exerciseId,
      machineId: loadType === 'bodyweight' || loadType === 'timed' ? null : machineId,
      ...load,
      // A hold is stored as one rep of its duration.
      reps: loadType === 'timed' ? 1 : displayReps,
      rpe: isWarmup ? null : displayRpe,
      isWarmup,
      targetRepLow: repLow,
      targetRepHigh: repHigh,
      orderIndex: nextOrderIndex(existingSets.data ?? []),
    });

    // Rest starts the moment the set is in, not when the user next looks at
    // the screen. Warmups are excluded — nobody rests two minutes after a bar.
    if (profile.data?.rest_auto !== false && !isWarmup) {
      restTimer.start(programTarget?.restSeconds ?? profile.data?.rest_seconds);
      // Until the next suggestion is worked out (if this screen stays open),
      // the Lock Screen shows the set just done.
      if (exercise) {
        setNext({
          exercise: exercise.name,
          kind: 'last',
          detail: loggedSetDetail({ ...load, reps: loadType === 'timed' ? 1 : displayReps }, unit),
        });
      }
    }

    if (thenAddAnother) {
      resetInputs();
      setRpe(null);
      setIsWarmup(false);
      setIsBodyweight(false);
      // Not awaited: offline these settle as errors and the cache already has
      // the set, so there is nothing to wait for either way.
      void history.refetch();
    } else {
      leaving.current = true;
      router.back();
    }
  };

  /**
   * One tap logs a warm-up from the helper, through the same queued write as
   * Save: offline it waits in the queue like any set. No rest timer, as for a
   * warm-up saved by hand, and the fields stay on the working set.
   */
  const logWarmup = (step: WarmupStep) => {
    if (!workoutId || !exerciseId) return;
    addSet.add({
      workoutId,
      exerciseId,
      machineId,
      weight: step.weight,
      isBodyweight: false,
      assistWeight: null,
      addedWeight: null,
      reps: step.reps,
      rpe: null,
      isWarmup: true,
      targetRepLow: repLow,
      targetRepHigh: repHigh,
      orderIndex: nextOrderIndex(existingSets.data ?? []),
    });
  };

  const exerciseOptions: Option[] =
    exercises.data?.map((e) => ({
      id: e.id,
      label: e.name,
      sublabel: exerciseSublabel(e.muscle_group, asLoadType(e.load_type)),
    })) ?? [];
  const machineOptions: Option[] = [
    { id: NO_MACHINE, label: 'No machine', sublabel: 'Free weights, or not on a stack' },
    ...(machines.data?.map((m) => ({
      id: m.id,
      label: m.label,
      sublabel: `${trimWeight(m.increment)} ${unit} steps`,
    })) ?? []),
  ];

  const repsStepper = (
    <NumberStepper
      label="Reps"
      value={displayReps}
      onChange={(n) => {
        setRepsTouched(true);
        setReps(n);
      }}
      min={1}
      max={MAX_REPS}
    />
  );

  /**
   * The suggestion card's two halves: the headline (the suggestion, or why
   * there isn't one) always shows; the reasoning, the estimate and last
   * time's sets wait behind "Show details".
   */
  function suggestionParts(): { headline: ReactNode; details: ReactNode[] } {
    const lastTime = !history.isLoading && last ? [<LastTime key="last" last={last} unit={unit} />] : [];
    const noHistory = (
      <Text style={text.bodyMuted}>
        No history for this exercise yet. Log this set and the next suggestion will use it.
      </Text>
    );
    const addedNote =
      displayAdded > 0 ? (
        <Text style={text.bodyMuted}>
          {'  '}+ {trimWeight(displayAdded)} {unit}
        </Text>
      ) : null;

    if (history.isLoading) {
      return { headline: <Text style={text.bodyMuted}>Loading your history…</Text>, details: lastTime };
    }
    if (loadType === 'timed') {
      if (holdRec?.suggestedSeconds == null) {
        const why = holdRec?.rationale ?? 'Log a hold to get a time target.';
        return { headline: <Text style={text.bodyMuted}>{why}</Text>, details: lastTime };
      }
      return {
        headline: (
          <Text style={styles.suggestBig}>
            {formatHold(holdRec.suggestedSeconds)} hold
            {addedNote}
          </Text>
        ),
        details: [
          <Text key="why" style={text.caption}>
            {holdRec.rationale}
          </Text>,
          ...lastTime,
        ],
      };
    }
    if (loadType === 'assisted') {
      if (bodyWeight == null) return { headline: <BodyweightPrompt unit={unit} />, details: lastTime };
      if (assistedRec?.suggestedAssist == null) return { headline: noHistory, details: lastTime };
      return {
        headline: (
          <Text style={styles.suggestBig}>
            {trimWeight(assistedRec.suggestedAssist)} {unit} assist
            <Text style={text.bodyMuted}>
              {'  '}× {assistedRec.repRange[0]}–{assistedRec.repRange[1]}
            </Text>
          </Text>
        ),
        details: [
          <Text key="why" style={text.caption}>
            {assistedRec.rationale}
          </Text>,
          <Text key="moving" style={text.caption}>
            Moving about {trimWeight(assistedRec.suggestedWeight ?? 0)} {unit}. Less assistance
            means you are getting stronger.
          </Text>,
          ...lastTime,
        ],
      };
    }
    if (loadType === 'bodyweight') {
      if (repsRec?.suggestedReps == null) {
        const why = repsRec?.rationale ?? 'Log a set to get a rep target.';
        return { headline: <Text style={text.bodyMuted}>{why}</Text>, details: lastTime };
      }
      return {
        headline: (
          <Text style={styles.suggestBig}>
            {repsRec.suggestedReps} reps
            {addedNote}
          </Text>
        ),
        details: [
          <Text key="why" style={text.caption}>
            {repsRec.rationale}
          </Text>,
          <Text key="max" style={text.caption}>
            Estimated max ≈ {repsRec.estimatedMaxReps} reps · {repsRec.confidence} confidence
          </Text>,
          ...lastTime,
        ],
      };
    }
    if (weightedRec?.suggestedWeight != null) {
      return {
        headline: (
          <Text style={styles.suggestBig}>
            {trimWeight(weightedRec.suggestedWeight)} {unit}
            <Text style={text.bodyMuted}>
              {'  '}× {weightedRec.repRange[0]}–{weightedRec.repRange[1]}
            </Text>
          </Text>
        ),
        details: [
          <Text key="why" style={text.caption}>
            {weightedRec.rationale}
          </Text>,
          ...(weightedRec.e1rm != null
            ? [
                <Text key="e1rm" style={text.caption}>
                  Working e1RM ≈ {trimWeight(weightedRec.e1rm)} {unit} · {weightedRec.confidence} confidence
                </Text>,
              ]
            : []),
          ...machineNotes.map((n) => (
            <Text key={n} style={text.caption}>
              {n}
            </Text>
          )),
          ...lastTime,
        ],
      };
    }
    if (firstTimeOnMachine && machine) {
      return {
        headline: (
          <Text style={text.bodyMuted}>
            First time doing this on {machine.label}. Pick a weight by feel: after this session the
            app learns how it compares with {onMachine!.unmatched.map(machineLabel).join(' and ')}{' '}
            and converts your weights from then on.
          </Text>
        ),
        details: lastTime,
      };
    }
    return { headline: noHistory, details: lastTime };
  }
  const suggestion = suggestionParts();

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content} {...keyboardAware}>
        {/* Exercise + machine selectors */}
        <SelectorRow
          label="Exercise"
          value={exercise?.name ?? 'Choose exercise'}
          placeholder={!exercise}
          onPress={() => setShowExercisePicker(true)}
        />
        {/* A pull-up bar or a plank has no weight stack, so these skip it. */}
        {loadType !== 'bodyweight' && loadType !== 'timed' ? (
          <SelectorRow
            label="Machine"
            value={machine?.label ?? 'Choose machine (optional)'}
            placeholder={!machine}
            onPress={() => setShowMachinePicker(true)}
          />
        ) : null}

        {offerAssisted && exercise ? (
          <AssistedOffer
            exerciseId={exercise.id}
            exerciseName={exercise.name}
            bodyWeight={bodyWeight}
            unit={unit}
            setsToConvert={setsToConvert}
            onConverted={resetInputs}
          />
        ) : null}

        {/* Recommendation: the suggestion, with the rest folded under it. */}
        {exerciseId ? (
          <Card title="Suggested next set">
            {suggestion.headline}
            {suggestion.details.length > 0 || whyLines.length > 0 ? (
              <View style={styles.toggles}>
                {suggestion.details.length > 0 ? (
                  <Pressable
                    style={styles.detailsToggle}
                    onPress={() => setShowDetails((open) => !open)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showDetails }}
                    accessibilityHint="Last time's sets and how the suggestion was worked out"
                  >
                    <Text style={styles.detailsToggleText}>{showDetails ? 'Hide details' : 'Show details'}</Text>
                    <Chevron open={showDetails} />
                  </Pressable>
                ) : null}
                {whyInput && whyLines.length > 0 ? (
                  <Pressable
                    style={styles.detailsToggle}
                    onPress={() => setShowWhy((open) => !open)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showWhy }}
                    accessibilityHint="The suggestion explained from your own sets"
                  >
                    <Text style={styles.detailsToggleText}>{WHY_LABEL[whyInput.kind]}</Text>
                    <Chevron open={showWhy} />
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            {showWhy && whyLines.length > 0 ? (
              <View style={styles.why}>
                {whyLines.map((line, i) => (
                  <Text key={i} style={text.caption}>
                    {line}
                  </Text>
                ))}
                <Pressable onPress={askCoach} accessibilityRole="link" hitSlop={8} style={styles.askCoach}>
                  <Text style={styles.detailsToggleText}>Ask the coach ›</Text>
                </Pressable>
              </View>
            ) : null}
            {showDetails ? suggestion.details : null}
          </Card>
        ) : null}

        {exerciseId && rangeFromPreset && (loadType === 'weighted' || loadType === 'assisted') ? (
          <Text style={[text.caption, styles.rangeNote]}>
            Aiming for {repLow}–{repHigh} reps, from this workout&apos;s preset.
          </Text>
        ) : null}

        {/* Only on screen once a rest is actually running. */}
        <RestTimerBar hideWhenIdle />

        {/* Inputs */}
        {loadType === 'assisted' ? (
          <View>
            <NumberStepper
              label={`Assistance (${unit})`}
              value={displayAssist}
              onChange={(n) => {
                setAssistTouched(true);
                setAssist(n);
              }}
              step={increment}
              precision={1}
              min={0}
              max={bodyWeight ?? undefined}
            />
            <Text style={[text.caption, styles.under]}>
              {assistError && bodyWeight != null
                ? assistError
                : bodyWeight != null
                  ? `Moving ${trimWeight(assistedLoad(bodyWeight, displayAssist))} ${unit}: ${trimWeight(bodyWeight)} bodyweight minus ${trimWeight(displayAssist)} assist.`
                  : 'Set your bodyweight above to log assisted sets.'}
            </Text>
          </View>
        ) : null}

        {loadType === 'timed' ? (
          <Card title="Time">
            <HoldTimer
              value={displayHold}
              target={suggestedHold}
              onChange={(s) => {
                setHoldTouched(true);
                setHold(s);
              }}
            />
          </Card>
        ) : null}

        {loadType === 'bodyweight' || loadType === 'timed' ? (
          <>
            {loadType === 'bodyweight' ? repsStepper : null}
            <View>
              <NumberStepper
                label={`Added weight (${unit})`}
                value={displayAdded}
                onChange={(n) => {
                  setAddedTouched(true);
                  setAdded(n);
                  // A new added weight has its own target.
                  setRepsTouched(false);
                  setHoldTouched(false);
                }}
                step={addedStep}
                precision={1}
                min={0}
              />
              <Text style={[text.caption, styles.under]}>
                {loadType === 'timed'
                  ? 'Leave at 0 for bodyweight, or add a plate or vest.'
                  : bodyWeight == null
                    ? 'Leave at 0 for plain bodyweight. Add your bodyweight in Profile so these sets count toward volume and records.'
                    : 'Leave at 0 for plain bodyweight, or add a vest or dip belt.'}
              </Text>
            </View>
          </>
        ) : null}

        {loadType === 'weighted' ? (
          <View>
            <NumberStepper
              label={`Weight (${unit})`}
              value={displayWeight}
              onChange={(n) => {
                setWeightTouched(true);
                setWeight(n);
                setIsBodyweight(false);
              }}
              step={increment}
              precision={1}
              min={0}
            />
            <View style={styles.bwRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: isBodyweight, disabled: bodyWeight == null }}
                onPress={toggleBodyweight}
                disabled={bodyWeight == null}
                style={[
                  styles.bwBtn,
                  isBodyweight && styles.bwBtnActive,
                  bodyWeight == null && styles.bwBtnDisabled,
                ]}
              >
                <Text style={[styles.bwText, isBodyweight && styles.bwTextActive]}>BW</Text>
              </Pressable>
              <Text style={[text.caption, styles.bwHint]}>
                {bodyWeight == null
                  ? 'Add your bodyweight in Profile to use BW'
                  : isBodyweight
                    ? `Using your bodyweight (${trimWeight(bodyWeight)} ${unit})`
                    : `Bodyweight exercise? Tap BW to load ${trimWeight(bodyWeight)} ${unit}`}
              </Text>
              {freeWeight === 'barbell' ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Plates per side"
                  onPress={() => {
                    // Puts the keyboard away first, so a weight being typed is in.
                    Keyboard.dismiss();
                    setShowPlates(true);
                  }}
                  style={({ pressed }) => [styles.bwBtn, pressed && styles.selectorPressed]}
                >
                  <Text style={styles.bwText}>Plates</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}

        {loadType === 'weighted' || loadType === 'assisted' ? repsStepper : null}

        <View style={styles.warmupRow}>
          <Text style={text.body}>Warmup set</Text>
          <Switch
            value={isWarmup}
            onValueChange={setIsWarmup}
            trackColor={{ true: colors.primary, false: colors.border }}
          />
        </View>

        {warmupSteps.length > 0 ? (
          <WarmupHelper
            steps={warmupSteps}
            unit={unit}
            working={displayWeight}
            isLogged={warmupLogged}
            onLog={logWarmup}
          />
        ) : null}

        {!isWarmup ? <RpeSelector value={displayRpe} onChange={setRpe} /> : null}
        {!isWarmup && rpe == null && lastRpe != null ? (
          <Text style={[text.caption, styles.rpeCarried]}>Same as your last set. Slide to change it.</Text>
        ) : null}
      </ScrollView>

      {blocker && exerciseId ? (
        <Text style={[text.caption, styles.blocker]} accessibilityLiveRegion="polite">
          {blocker}
        </Text>
      ) : null}
      <View style={[styles.footer, blocker && exerciseId ? styles.footerUnderBlocker : null]}>
        <Button
          label="Save & add another"
          variant="secondary"
          onPress={() => save(true)}
          disabled={!canSave}
          style={styles.footerBtn}
        />
        <Button
          label="Save set"
          onPress={() => save(false)}
          disabled={!canSave}
          style={styles.footerBtn}
        />
      </View>

      <SelectSheet
        visible={showExercisePicker}
        title="Pick an exercise"
        options={exerciseOptions}
        pinned={{ title: 'RECENT', ids: recentExercises.data ?? [], restTitle: 'ALL EXERCISES' }}
        onSelect={pickExercise}
        onClose={() => setShowExercisePicker(false)}
        createLabel="New exercise"
        onCreate={(q) => {
          setPendingName(q);
          setShowExercisePicker(false);
          setShowCreateExercise(true);
        }}
      />
      <SelectSheet
        visible={showMachinePicker}
        title="Pick a machine"
        options={machineOptions}
        onSelect={pickMachine}
        onClose={() => setShowMachinePicker(false)}
        createLabel="New machine"
        onCreate={(q) => {
          setPendingName(q);
          setShowMachinePicker(false);
          setShowCreateMachine(true);
        }}
      />

      <CreateExerciseModal
        visible={showCreateExercise}
        initialName={pendingName}
        busy={createExercise.isPending}
        onClose={() => setShowCreateExercise(false)}
        onSubmit={async (input) => {
          const created = await createExercise.mutateAsync(input);
          setShowCreateExercise(false);
          pickExercise(created.id);
        }}
      />
      {freeWeight === 'barbell' ? (
        <PlateSheet
          visible={showPlates}
          onClose={() => setShowPlates(false)}
          unit={unit}
          target={displayWeight}
          onUse={(total) => {
            setWeightTouched(true);
            setWeight(total);
            setIsBodyweight(false);
          }}
        />
      ) : null}
      <CreateMachineModal
        visible={showCreateMachine}
        initialLabel={pendingName}
        busy={createMachine.isPending}
        onClose={() => setShowCreateMachine(false)}
        onSubmit={async (input) => {
          const created = await createMachine.mutateAsync(input);
          setShowCreateMachine(false);
          pickMachine(created.id);
        }}
      />
    </SafeAreaView>
  );
}

/** The last session's sets, one a line: W for a warm-up, the top set in bold. */
function LastTime({ last, unit }: { last: LastSession; unit: string }) {
  const rows = last.sets.map((s, i) => {
    // Working sets are numbered from 1; warm-ups don't count.
    const working = last.sets.slice(0, i + 1).filter((x) => !x.isWarmup).length;
    const summary = formatSetSummary(s, unit);
    return {
      key: i,
      mark: s.isWarmup ? 'W' : String(working),
      text: s.rpe != null ? `${summary}  RPE ${s.rpe}` : summary,
      top: i === last.topIndex,
      spoken: `${s.isWarmup ? 'Warm-up' : `Set ${working}`}, ${summary}${i === last.topIndex ? ', top set' : ''}`,
    };
  });
  const day = sessionDay(last.performedAt);
  return (
    <View style={styles.lastTime} accessible accessibilityLabel={`Last time, ${day}: ${rows.map((r) => r.spoken).join('; ')}`}>
      <Text style={text.caption}>Last time ({day})</Text>
      {rows.map((r) => (
        <View key={r.key} style={styles.lastRow}>
          <Text style={styles.lastMark}>{r.mark}</Text>
          <Text style={[text.caption, r.top && styles.lastTimeSet]}>{r.text}</Text>
          {r.top ? <Text style={styles.lastTop}>TOP</Text> : null}
        </View>
      ))}
    </View>
  );
}

/** The suggestion card's fold arrow: down to open, up to close. */
function Chevron({ open }: { open: boolean }) {
  return (
    <Svg width={12} height={12} viewBox="0 0 12 12">
      <Path
        d={open ? 'M2 8l4-4 4 4' : 'M2 4l4 4 4-4'}
        stroke={colors.primary}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

/** "today", "yesterday" or "Sep 12, 2026", for the last-time line. */
function sessionDay(when: string | number | Date): string {
  const day = toLocalDateString(when);
  if (day === todayLocal()) return 'today';
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === toLocalDateString(yesterday)) return 'yesterday';
  return formatDate(when);
}

/**
 * Assisted sets are bodyweight minus assistance, so they cannot be logged
 * without a bodyweight. Asking for it here beats sending someone to Profile
 * mid-set.
 */
function BodyweightPrompt({ unit }: { unit: string }) {
  const update = useUpdateProfile();
  // Stamped only with the unit the profile really has, not the 'lb' shown
  // while it loads.
  const savedUnit = useProfile().data?.unit;
  const [value, setValue] = useState(unit === 'kg' ? 75 : 170);
  return (
    <View style={styles.prompt}>
      <Text style={text.body}>Assisted exercises need your bodyweight.</Text>
      <Text style={text.caption}>
        The assistance you set is taken off it to work out what you actually lifted. You can change
        it any time in Profile.
      </Text>
      <NumberStepper
        label={`Bodyweight (${unit})`}
        value={value}
        onChange={setValue}
        // Save can be tapped with the keyboard still up, before the field reports.
        onTyping={(typed) => {
          const n = parseInlineNumber(typed, { min: 1, max: 1000, precision: 1 });
          if (n != null) setValue(n);
        }}
        step={unit === 'kg' ? 0.5 : 1}
        precision={1}
        min={1}
        max={1000}
      />
      <Button
        label="Save bodyweight"
        onPress={() => update.mutate(bodyWeightPatch(value, savedUnit))}
        loading={update.isPending}
      />
    </View>
  );
}

/** The picker's "No machine" option. */
/**
 * Shown for the user's own exercise named like an assisted machine but set up
 * as Weights: switching converts it and the sets already logged on it.
 */
function AssistedOffer({
  exerciseId,
  exerciseName,
  bodyWeight,
  unit,
  setsToConvert,
  onConverted,
}: {
  exerciseId: string;
  exerciseName: string;
  bodyWeight: number | null;
  unit: string;
  setsToConvert: number;
  onConverted: () => void;
}) {
  const convert = useConvertToAssisted();

  const confirm = () => {
    if (bodyWeight == null) return;
    Alert.alert(
      'Switch to Assisted?',
      setsToConvert > 0
        ? `The ${setsToConvert} set${setsToConvert === 1 ? '' : 's'} already logged are converted too: the number entered becomes the assistance, and the weight lifted becomes your bodyweight (${trimWeight(bodyWeight)} ${unit}) minus it.`
        : 'From now on the number you enter is the assistance.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Switch',
          onPress: () =>
            convert.mutate(
              { exerciseId, bodyWeight },
              {
                onSuccess: onConverted,
                onError: (e) => Alert.alert("Couldn't switch it", e instanceof Error ? e.message : String(e)),
              },
            ),
        },
      ],
    );
  };

  return (
    <Card title="Assisted machine?">
      <Text style={text.body}>
        {exerciseName} is set up as Weights, so the number you enter is read as weight lifted. After
        a hard set it suggests a lower number, which on an assisted machine means less help.
      </Text>
      <Text style={text.caption}>
        Switch it to Assisted and the number is the assistance instead, so a hard set suggests
        more.
        {bodyWeight == null ? ' Add your bodyweight in Profile first: the weight lifted is worked out from it.' : ''}
      </Text>
      <Button
        label="Switch to Assisted"
        variant="secondary"
        onPress={confirm}
        disabled={bodyWeight == null}
        loading={convert.isPending}
      />
    </Card>
  );
}

const NO_MACHINE = '__none__';

function SelectorRow({
  label,
  value,
  placeholder,
  onPress,
}: {
  label: string;
  value: string;
  placeholder: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable style={({ pressed }) => [styles.selector, pressed && styles.selectorPressed]} onPress={onPress}>
      <Text style={text.label}>{label.toUpperCase()}</Text>
      <Text style={[text.body, placeholder && { color: colors.textFaint }]}>{value}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.lg },
  selector: {
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  selectorPressed: { backgroundColor: colors.border },
  suggestBig: { color: colors.primary, fontSize: 28, fontWeight: '800' },
  toggles: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.lg, rowGap: spacing.sm },
  detailsToggle: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing.xs },
  why: { gap: spacing.xs },
  askCoach: { alignSelf: 'flex-start', marginTop: spacing.xs },
  detailsToggleText: { color: colors.primary, fontSize: 13, fontWeight: '600' },
  under: { marginTop: spacing.sm },
  lastTime: { marginTop: spacing.sm, gap: 2 },
  lastRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  lastMark: { width: 16, color: colors.textFaint, fontSize: 12, fontWeight: '700', textAlign: 'right' },
  lastTop: { color: colors.primary, fontSize: 11, fontWeight: '800' },
  rangeNote: { marginTop: -spacing.sm },
  lastTimeSet: { color: colors.text, fontWeight: '700' },
  prompt: { gap: spacing.sm },
  warmupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
  },
  footer: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footerBtn: { flex: 1 },
  blocker: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    textAlign: 'center',
  },
  footerUnderBlocker: { borderTopWidth: 0, paddingTop: spacing.sm },
  rpeCarried: { marginTop: -spacing.sm },
  bwRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  bwBtn: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  bwBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  bwBtnDisabled: { opacity: 0.4 },
  bwText: { color: colors.text, fontSize: 15, fontWeight: '800' },
  bwTextActive: { color: colors.onPrimary },
  bwHint: { flex: 1 },
});

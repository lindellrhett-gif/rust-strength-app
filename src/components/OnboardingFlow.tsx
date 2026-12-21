import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Button } from './Button';
import { Card } from './Card';
import { FirstWeekCard } from './FirstWeekCard';
import { ProgramPickCard } from './programs/ProgramPickCard';
import { ModalScreen } from './ModalScreen';
import { OnboardingTour } from './OnboardingCards';
import { ProUpsell } from './ProUpsell';
import { ReminderControls } from './ReminderControls';
import type { OnboardingMode } from '@/data/onboarding';
import { useProfile, useUpdateProfile, type ProfileUpdate } from '@/data/profile';
import { useProStatus } from '@/data/subscription';
import { hasFeature } from '@/domain/entitlements';
import { firstWeekDates, firstWeekSplit } from '@/domain/firstWeek';
import { EQUIPMENT_OPTIONS } from '@/domain/generator';
import { weekdaysOf } from '@/domain/reminders';
import {
  DAY_CHOICES,
  EXPERIENCE,
  GOALS,
  QUESTION_HINT,
  QUESTION_STEPS,
  QUESTION_TITLE,
  WHYS,
  answersPatch,
  canContinue,
  clampStep,
  daysLabel,
  initialAnswers,
  offerCoachShare,
  planSummary,
  shouldAskQuestions,
  type Choice,
  type TrainingAnswers,
} from '@/domain/trainingGoal';
import type { EquipmentKind } from '@/lib/database.types';
import { todayLocal } from '@/lib/dates';
import { subscriptionsOn } from '@/lib/purchases';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

type Stage = 'questions' | 'plan' | 'tour';

interface OnboardingFlowProps {
  visible: boolean;
  mode: OnboardingMode;
  onDone: () => void;
}

/**
 * First run, in one modal so nothing has to hand over between two: the
 * questions (src/domain/trainingGoal.ts), the plan page with the Pro trial,
 * then the welcome cards. From Profile it shows the cards alone ("How this
 * app works") or the questions alone ("Your goal").
 */
export function OnboardingFlow({ visible, mode, onDone }: OnboardingFlowProps) {
  // Out here, where it stays mounted: a save still running when the questions
  // close keeps its error handling (React Query drops a mutate's callbacks
  // once the component that called it unmounts).
  const update = useUpdateProfile();
  const save: SaveAnswers = (patch, onFailed) =>
    update.mutate(patch, {
      onError: () => {
        onFailed();
        Alert.alert('Couldn’t save your answers', 'You can set your goal any time under Profile.');
      },
    });

  return (
    <ModalScreen visible={visible} animationType="fade" onRequestClose={onDone}>
      {/* Mounted only while open, so each opening starts from the beginning. */}
      {visible ? <FlowSteps mode={mode} onDone={onDone} save={save} /> : null}
    </ModalScreen>
  );
}

/** Saves the answers, queued like any profile change; `onFailed` runs if the server refuses them. */
type SaveAnswers = (patch: ProfileUpdate, onFailed: () => void) => void;

/**
 * Where the flow starts, or null while first run waits for the profile to
 * say whether the questions are needed. Without a profile (offline, or it
 * failed) it starts at the cards; the questions stay in Profile > Your goal.
 */
function startStage(mode: OnboardingMode, profile: ReturnType<typeof useProfile>): Stage | null {
  if (mode === 'goal') return 'questions';
  if (mode === 'tour') return 'tour';
  if (profile.data) return shouldAskQuestions(profile.data) ? 'questions' : 'tour';
  // Still being fetched; offline (paused) or failed goes straight to the cards.
  return profile.fetchStatus === 'fetching' ? null : 'tour';
}

function FlowSteps({ mode, onDone, save }: { mode: OnboardingMode; onDone: () => void; save: SaveAnswers }) {
  const profile = useProfile();
  const router = useRouter();
  const [stage, setStage] = useState<Stage | null>(() => startStage(mode, profile));
  const [plan, setPlan] = useState<{ answers: TrainingAnswers; repRange: [number, number] | null } | null>(null);

  // Settled once, the first time it can be, so a profile that loads halfway
  // through the cards doesn't jump back to the questions. Set while
  // rendering, which React allows for state derived from props.
  const start = stage ?? startStage(mode, profile);
  if (stage == null && start != null) setStage(start);
  if (start == null) {
    return (
      <View style={styles.waiting}>
        <ActivityIndicator color={colors.primary} />
        <Pressable onPress={() => setStage('tour')} hitSlop={12} accessibilityRole="button">
          <Text style={styles.link}>Skip</Text>
        </Pressable>
      </View>
    );
  }

  const finishQuestions = (answers: TrainingAnswers, patch: ProfileUpdate, repRange: [number, number] | null) => {
    // A refused save: the plan page stops saying the rep range changed.
    save(patch, () => setPlan((p) => (p ? { ...p, repRange: null } : p)));
    if (mode === 'goal') {
      onDone();
      return;
    }
    setPlan({ answers, repRange });
    setStage('plan');
  };

  if (start === 'questions') {
    return (
      <Questions
        mode={mode}
        onDone={finishQuestions}
        onSkip={mode === 'goal' ? onDone : () => setStage('tour')}
      />
    );
  }
  if (start === 'plan' && plan) {
    return (
      <PlanPage
        answers={plan.answers}
        repRange={plan.repRange}
        onNext={() => setStage('tour')}
        onOpenProgram={(id) => {
          // The cards can be seen again from Profile > How this app works.
          onDone();
          router.push(`/programs/${id}`);
        }}
      />
    );
  }
  return <OnboardingTour onDone={onDone} />;
}

function Questions({
  mode,
  onDone,
  onSkip,
}: {
  mode: OnboardingMode;
  /** The last answer is in: what to save, and the rep range it sets, if any. */
  onDone: (answers: TrainingAnswers, patch: ProfileUpdate, repRange: [number, number] | null) => void;
  onSkip: () => void;
}) {
  const profile = useProfile();
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<TrainingAnswers>(() => initialAnswers(profile.data));
  // Their coach is already on, under a consent that didn't list these: it
  // reads them only if they say so here. Off until they do.
  const [offerShare] = useState(() => offerCoachShare(profile.data));
  const [share, setShare] = useState(false);
  const step = QUESTION_STEPS[index];
  const last = index === QUESTION_STEPS.length - 1;

  const set = (change: Partial<TrainingAnswers>) => setAnswers((a) => ({ ...a, ...change }));
  const back = () => (index === 0 ? onSkip() : setIndex(clampStep(index - 1)));

  const next = () => {
    if (!canContinue(step, answers)) return;
    if (!last) {
      setIndex(clampStep(index + 1));
      return;
    }
    const current = profile.data;
    const { patch, repRange } = answersPatch(
      answers,
      current ?? { target_rep_low: 0, target_rep_high: 0 },
      { now: new Date(), setRepRange: mode === 'first' && !!current, shareWithCoach: offerShare && share },
    );
    onDone(answers, patch, repRange);
  };

  return (
    <>
      <View style={styles.topBar}>
        {index > 0 ? (
          <Pressable onPress={back} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
            <Text style={styles.link}>Back</Text>
          </Pressable>
        ) : (
          <Text style={text.label}>{mode === 'goal' ? 'YOUR GOAL' : 'SET UP YOUR TRAINING'}</Text>
        )}
        <Text style={text.caption}>
          {index + 1} of {QUESTION_STEPS.length}
        </Text>
        <Pressable onPress={onSkip} hitSlop={12} accessibilityRole="button">
          <Text style={styles.link}>{mode === 'goal' ? 'Cancel' : 'Skip'}</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.title} accessibilityRole="header">
          {QUESTION_TITLE[step]}
        </Text>
        {QUESTION_HINT[step] ? <Text style={text.bodyMuted}>{QUESTION_HINT[step]}</Text> : null}

        {step === 'goal' ? (
          <Options choices={GOALS} selected={answers.goal} onPick={(goal) => set({ goal })} />
        ) : step === 'why' ? (
          <Options choices={WHYS} selected={answers.why} onPick={(why) => set({ why })} />
        ) : step === 'experience' ? (
          <Options choices={EXPERIENCE} selected={answers.experience} onPick={(experience) => set({ experience })} />
        ) : step === 'days' ? (
          <View style={styles.chips}>
            {DAY_CHOICES.map((d) => (
              <Chip
                key={d}
                label={daysLabel(d)}
                accessibilityLabel={`${daysLabel(d)} days a week`}
                on={answers.days === d}
                onPress={() => set({ days: d })}
              />
            ))}
          </View>
        ) : (
          <View style={styles.chips}>
            {EQUIPMENT_OPTIONS.map((kind: EquipmentKind) => {
              const on = answers.equipment.includes(kind);
              return (
                <Chip
                  key={kind}
                  label={kind}
                  on={on}
                  onPress={() =>
                    set({
                      equipment: on ? answers.equipment.filter((e) => e !== kind) : [...answers.equipment, kind],
                    })
                  }
                />
              );
            })}
          </View>
        )}

        {last && offerShare ? (
          <View style={styles.share}>
            <View style={styles.shareText}>
              <Text style={text.body}>Let the AI coach read these</Text>
              <Text style={text.caption}>
                Your answers go to Anthropic with your training summary, so the coach can aim its advice at your
                goal. Turn the coach off to stop it.
              </Text>
            </View>
            <Switch
              value={share}
              onValueChange={setShare}
              trackColor={{ true: colors.primary, false: colors.border }}
              accessibilityLabel="Let the AI coach read these answers"
            />
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        <Button
          label={last ? (mode === 'goal' ? 'Save' : 'See my plan') : 'Continue'}
          size="lg"
          onPress={next}
          disabled={!canContinue(step, answers)}
        />
      </View>
    </>
  );
}

function Options<T extends string>({
  choices,
  selected,
  onPick,
}: {
  choices: Choice<T>[];
  selected: T | null;
  onPick: (id: T) => void;
}) {
  return (
    <View style={styles.options} accessibilityRole="radiogroup">
      {choices.map((c) => {
        const on = c.id === selected;
        return (
          <Pressable
            key={c.id}
            onPress={() => onPick(c.id)}
            style={[styles.option, on && styles.optionOn]}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={c.detail ? `${c.label}. ${c.detail}` : c.label}
          >
            <Text style={[styles.optionLabel, on && styles.optionLabelOn]}>{c.label}</Text>
            {c.detail ? <Text style={text.caption}>{c.detail}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function Chip({
  label,
  on,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, on && styles.chipOn]}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={accessibilityLabel}
    >
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

/**
 * What the answers set up, and for someone without Pro, the coach and the
 * trial (the same Pro page Coach shows). Continue goes on to the cards either
 * way: the trial is never in the way.
 */
function PlanPage({
  answers,
  repRange,
  onNext,
  onOpenProgram,
}: {
  answers: TrainingAnswers;
  repRange: [number, number] | null;
  onNext: () => void;
  onOpenProgram: (programId: string) => void;
}) {
  const status = useProStatus();
  const plan = planSummary(answers, repRange);
  const canOffer = subscriptionsOn && hasFeature('coach');
  const offerPro = canOffer && status.data?.active === false;
  const checking = canOffer && status.isLoading;
  // Reminders switched on here start on the first week's training days.
  const split = firstWeekSplit(answers.days, answers.experience);
  const trainingDays = split ? weekdaysOf(firstWeekDates(split, todayLocal()).map((s) => s.date)) : undefined;

  return (
    <>
      <View style={styles.topBar}>
        <Text style={text.label}>YOUR PLAN</Text>
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.title} accessibilityRole="header">
          {plan.headline}
        </Text>
        {plan.because ? <Text style={styles.because}>{plan.because}</Text> : null}
        {plan.repRange ? <Text style={text.bodyMuted}>{plan.repRange}</Text> : null}
        <FirstWeekCard answers={answers} repRange={repRange} />
        <ProgramPickCard answers={answers} onOpen={onOpenProgram} />
        <Card title="Reminders">
          <ReminderControls suggestedDays={trainingDays} />
        </Card>
        {offerPro ? (
          <>
            <Text style={text.body}>{plan.coach}</Text>
            <ProUpsell first="coach" />
          </>
        ) : null}
        {checking ? <ActivityIndicator color={colors.primary} /> : null}
      </ScrollView>
      <View style={styles.footer}>
        <Button
          label={offerPro ? 'Not now' : 'Continue'}
          variant={offerPro ? 'secondary' : 'primary'}
          size="lg"
          onPress={onNext}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: 48,
  },
  link: { color: colors.textMuted, fontSize: 15, fontWeight: '700' },
  body: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.md },
  title: { color: colors.text, fontSize: 26, fontWeight: '800' },
  because: { color: colors.text, fontSize: 17, lineHeight: 24, fontWeight: '600' },

  options: { gap: spacing.sm, marginTop: spacing.sm },
  option: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: 2,
  },
  optionOn: { borderColor: colors.primary, backgroundColor: colors.surfaceRaised },
  optionLabel: { color: colors.text, fontSize: 17, fontWeight: '600' },
  optionLabelOn: { color: colors.primary },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  chip: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.textMuted, fontSize: 16, fontWeight: '600', textTransform: 'capitalize' },
  chipTextOn: { color: colors.onPrimary },

  footer: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  waiting: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  share: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  shareText: { flex: 1, gap: 2 },
});

/**
 * The first-run questions: what someone is training for, why, how long
 * they've lifted, how many days a week they can train and what equipment they
 * have (migration 0060).
 *
 * Asked once after sign-up, before the welcome cards, and again from Profile.
 * The answers go to the AI coach with the rest of the training summary, and
 * on first run a goal can set the rep range the weight suggestions aim for.
 *
 * Every answer is picked from a list, never typed, so nothing personal ends up
 * in it. There is no weight-loss goal: the app doesn't know yet whether
 * someone is an adult, and weight-loss goals are offered only to adults.
 */

import type { EquipmentKind, Profile, Database } from '@/lib/database.types';
import { DEFAULT_REP_RANGE } from './recommender';

type ProfileUpdate = Database['public']['Tables']['profiles']['Update'];

export type TrainingGoal = 'strength' | 'muscle' | 'health' | 'sport' | 'comeback';
export type TrainingWhy = 'confidence' | 'longevity' | 'energy' | 'sport' | 'prove';
export type TrainingExperience = 'new' | 'under_1' | 'one_to_3' | 'over_3';

export interface Choice<T> {
  id: T;
  label: string;
  /** One line under the label, where it helps. */
  detail?: string;
}

export const GOALS: Choice<TrainingGoal>[] = [
  { id: 'strength', label: 'Get stronger', detail: 'Lift heavier on the big lifts' },
  { id: 'muscle', label: 'Build muscle', detail: 'Add size where you want it' },
  { id: 'health', label: 'Get fit and healthy', detail: 'Feel better and move well' },
  { id: 'sport', label: 'Train for a sport', detail: 'Strength that carries over' },
  { id: 'comeback', label: 'Get back into lifting', detail: 'Rebuild after time off' },
];

export const WHYS: Choice<TrainingWhy>[] = [
  { id: 'confidence', label: 'Feel more confident' },
  { id: 'longevity', label: 'Stay healthy for years to come' },
  { id: 'energy', label: 'Have more energy' },
  { id: 'sport', label: 'Play my sport better' },
  { id: 'prove', label: 'Prove it to myself' },
];

export const EXPERIENCE: Choice<TrainingExperience>[] = [
  { id: 'new', label: 'New to lifting' },
  { id: 'under_1', label: 'Less than a year' },
  { id: 'one_to_3', label: '1 to 3 years' },
  { id: 'over_3', label: 'More than 3 years' },
];

/** Days a week on offer. The last one means "that many or more". */
export const DAY_CHOICES = [1, 2, 3, 4, 5, 6] as const;

export function daysLabel(days: number): string {
  return days >= DAY_CHOICES[DAY_CHOICES.length - 1] ? `${days}+` : String(days);
}

/** How "because ..." reads on the plan page, after "Because you want to". */
const WHY_PHRASE: Record<TrainingWhy, string> = {
  confidence: 'feel more confident',
  longevity: 'stay healthy for years to come',
  energy: 'have more energy',
  sport: 'play your sport better',
  prove: 'prove it to yourself',
};

/** The goal as it reads after "built around" or "aimed at". */
const GOAL_PHRASE: Record<TrainingGoal, string> = {
  strength: 'getting stronger',
  muscle: 'building muscle',
  health: 'getting fit and healthy',
  sport: 'training for your sport',
  comeback: 'getting back into lifting',
};

export interface TrainingAnswers {
  goal: TrainingGoal | null;
  why: TrainingWhy | null;
  experience: TrainingExperience | null;
  days: number | null;
  equipment: EquipmentKind[];
}

export const QUESTION_STEPS = ['goal', 'why', 'experience', 'days', 'equipment'] as const;
export type QuestionStep = (typeof QUESTION_STEPS)[number];

export const QUESTION_TITLE: Record<QuestionStep, string> = {
  goal: 'What are you training for?',
  why: 'Why does that matter to you?',
  experience: 'How long have you been lifting?',
  days: 'How many days a week can you train?',
  equipment: 'What equipment do you usually have?',
};

export const QUESTION_HINT: Partial<Record<QuestionStep, string>> = {
  goal: 'You can let the AI coach read your answers, so its advice fits.',
  why: 'Your coach keeps this in mind.',
  equipment: 'Pick all that apply. Used when you generate a workout.',
};

const known = <T extends string>(list: Choice<T>[], value: unknown): T | null =>
  list.some((c) => c.id === value) ? (value as T) : null;

/** A saved day count as one of the chips: 7 is "6+", and one the chips don't offer counts as unanswered. */
function dayChoice(days: number | null | undefined): number | null {
  if (typeof days !== 'number' || !Number.isInteger(days)) return null;
  const most = DAY_CHOICES[DAY_CHOICES.length - 1];
  if (days >= most && days <= 7) return most;
  return (DAY_CHOICES as readonly number[]).includes(days) ? days : null;
}

/** What the questions start from: the saved answers, if any. */
export function initialAnswers(profile: Profile | undefined): TrainingAnswers {
  return {
    goal: known(GOALS, profile?.training_goal),
    why: known(WHYS, profile?.training_why),
    experience: known(EXPERIENCE, profile?.training_experience),
    days: dayChoice(profile?.training_days),
    equipment: [...(profile?.equipment ?? [])],
  };
}

/** Continue needs an answer, except for equipment, where none is a fair answer. */
export function canContinue(step: QuestionStep, a: TrainingAnswers): boolean {
  switch (step) {
    case 'goal':
      return a.goal != null;
    case 'why':
      return a.why != null;
    case 'experience':
      return a.experience != null;
    case 'days':
      return a.days != null;
    case 'equipment':
      return true;
  }
}

/** Keeps a step index inside the questions. */
export function clampStep(index: number): number {
  if (!Number.isFinite(index)) return 0;
  return Math.min(QUESTION_STEPS.length - 1, Math.max(0, Math.round(index)));
}

/**
 * The rep range a goal points to, for the weight suggestions (which aim for
 * failure inside it). Null leaves the range alone.
 */
export function suggestedRepRange(goal: TrainingGoal | null): [number, number] | null {
  switch (goal) {
    case 'strength':
      return [3, 6];
    case 'muscle':
    case 'health':
      return [8, 12];
    case 'sport':
      return [4, 8];
    default:
      return null;
  }
}

/** True while the profile still has the range every account starts with. */
export function isDefaultRepRange(profile: Pick<Profile, 'target_rep_low' | 'target_rep_high'>): boolean {
  return profile.target_rep_low === DEFAULT_REP_RANGE[0] && profile.target_rep_high === DEFAULT_REP_RANGE[1];
}

/**
 * The profile change that saves the answers. On first run (`setRepRange`), a
 * goal also sets the rep range, but only over the starting range: a range
 * someone chose themselves is theirs.
 */
export function answersPatch(
  a: TrainingAnswers,
  profile: Pick<Profile, 'target_rep_low' | 'target_rep_high'>,
  opts: { now: Date; setRepRange: boolean; shareWithCoach?: boolean },
): { patch: ProfileUpdate; repRange: [number, number] | null } {
  const patch: ProfileUpdate = {
    training_goal: a.goal,
    training_why: a.why,
    training_experience: a.experience,
    training_days: a.days,
    training_answered_at: opts.now.toISOString(),
    equipment: a.equipment,
  };
  if (opts.shareWithCoach) patch.coach_goal_consented_at = opts.now.toISOString();
  const range = opts.setRepRange && isDefaultRepRange(profile) ? suggestedRepRange(a.goal) : null;
  if (range) {
    patch.target_rep_low = range[0];
    patch.target_rep_high = range[1];
    // The server checks again against the stored range (migration 0060), for
    // a save that waited offline while the range changed on another phone.
    patch.training_rep_if_default = true;
  }
  return { patch, repRange: range };
}

/**
 * Whether the coach may read the answers: it's on, and they let it. The
 * server clears the permission whenever the coach consent changes without it
 * (migration 0060), and the coach function applies the same rule
 * (goalConsentCovers in supabase/functions/_shared/coach.ts).
 */
export function coachReadsAnswers(
  profile: Pick<Profile, 'coach_consented_at' | 'coach_goal_consented_at'> | undefined,
): boolean {
  return !!profile?.coach_consented_at && !!profile?.coach_goal_consented_at;
}

/** The coach is on but hasn't been allowed the answers: the questions offer it. */
export function offerCoachShare(profile: Profile | undefined): boolean {
  return !!profile?.coach_consented_at && profileHasTrainingGoal(profile) && !coachReadsAnswers(profile);
}

/** False on a server without migration 0060: the questions are left out there. */
export function profileHasTrainingGoal(profile: Profile | undefined): boolean {
  return !!profile && 'training_answered_at' in profile;
}

/**
 * How new an account must be for first run to ask the questions. Someone
 * signing in to an older account on a new phone gets the cards alone, and
 * finds the questions under Profile > Your goal.
 */
export const NEW_ACCOUNT_DAYS = 14;

/**
 * Whether first run asks the questions: only if the server can keep the
 * answers, they're not answered yet, and the account is new.
 */
export function shouldAskQuestions(profile: Profile | undefined, now: Date = new Date()): boolean {
  if (!profileHasTrainingGoal(profile) || profile!.training_answered_at != null) return false;
  const created = Date.parse(profile!.created_at);
  return Number.isFinite(created) && now.getTime() - created < NEW_ACCOUNT_DAYS * 86_400_000;
}

export function goalLabel(goal: TrainingGoal | null | undefined): string | null {
  return GOALS.find((g) => g.id === goal)?.label ?? null;
}

export interface PlanSummary {
  headline: string;
  because: string | null;
  repRange: string | null;
  coach: string;
}

/** The plan page after the questions. */
export function planSummary(a: TrainingAnswers, repRange: [number, number] | null): PlanSummary {
  const goal = goalLabel(a.goal) ?? 'Your training';
  const headline = a.days != null ? `${goal}, ${daysLabel(a.days)} days a week` : goal;
  const because = a.why ? `Because you want to ${WHY_PHRASE[a.why]}.` : null;
  const reps = repRange
    ? `Weight suggestions now aim for ${repRange[0]} to ${repRange[1]} reps, a common range for ${
        a.goal ? GOAL_PHRASE[a.goal] : 'your goal'
      }. You can change it in Profile.`
    : null;
  const coach = a.goal
    ? `The AI coach in Pro aims its advice at ${GOAL_PHRASE[a.goal]}${
        a.why ? ', and keeps your reason in mind' : ''
      }.`
    : 'The AI coach in Pro answers from your own training.';
  return { headline, because, repRange: reps, coach };
}

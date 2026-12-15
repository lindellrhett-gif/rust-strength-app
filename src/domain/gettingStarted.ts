/**
 * The "Getting started" checklist on Today for a new account.
 *
 * It opens with steps already ticked (the account, and the goal for anyone
 * who answered the first-run questions), so the bar starts part-filled: a
 * head start makes people likelier to finish (the endowed progress effect).
 * The rest are the things that keep someone training: a first workout,
 * reminders, and a friend.
 */

import { NEW_ACCOUNT_DAYS } from './trainingGoal';

export type GettingStartedStepId = 'account' | 'goal' | 'workout' | 'reminders' | 'friend';

export interface GettingStartedStep {
  id: GettingStartedStepId;
  label: string;
  done: boolean;
}

export interface GettingStartedInput {
  /** The server keeps a training goal (migration 0060), so the goal step can be offered. */
  goalAvailable: boolean;
  goalSet: boolean;
  /** Any workout or activity logged. */
  trained: boolean;
  /** Either reminder is on, on this phone. */
  reminders: boolean;
  /** A friend accepted, or a request sent. */
  friend: boolean;
}

export function gettingStartedSteps(input: GettingStartedInput): GettingStartedStep[] {
  const steps: GettingStartedStep[] = [{ id: 'account', label: 'Create your account', done: true }];
  if (input.goalAvailable) steps.push({ id: 'goal', label: 'Set your goal', done: input.goalSet });
  steps.push(
    { id: 'workout', label: 'Log your first workout', done: input.trained },
    { id: 'reminders', label: 'Turn on reminders', done: input.reminders },
    { id: 'friend', label: 'Add a friend', done: input.friend },
  );
  return steps;
}

export function stepsDone(steps: GettingStartedStep[]): number {
  return steps.filter((s) => s.done).length;
}

/**
 * Shown on an account under two weeks old, until every step is done or it's
 * hidden. An unreadable creation date counts as old: better no card than one
 * that never goes away.
 */
export function showGettingStarted(input: {
  createdAt: string | null | undefined;
  now: Date;
  hidden: boolean;
  steps: GettingStartedStep[];
}): boolean {
  if (input.hidden || input.steps.every((s) => s.done)) return false;
  const created = input.createdAt ? Date.parse(input.createdAt) : NaN;
  return Number.isFinite(created) && input.now.getTime() - created < NEW_ACCOUNT_DAYS * 86_400_000;
}

/** Device storage key for "Hide", per account, so a second account on the phone still sees its own. */
export function gettingStartedHiddenKey(userId: string): string {
  return `getting-started-hidden:${userId}`;
}

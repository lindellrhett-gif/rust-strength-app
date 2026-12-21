/**
 * Planning sessions and rest days on the Calendar: for today or a day still to
 * come. A day that has passed can have a workout or activity logged on it,
 * but not a plan or a rest day (a rest day keeps a streak alive, so adding one
 * afterwards would rescue a streak that was really broken).
 *
 * Dates are local YYYY-MM-DD strings, which sort the same way as the days.
 */
export function canPlanOn(date: string, today: string): boolean {
  return date >= today;
}

/** The parts of a planned session that decide what Start workout does. */
export interface PlanRef {
  scheduled_for: string;
  template_id: string | null;
  title: string;
}

/**
 * The plan whose preset Start workout on Today loads: the first one planned
 * for today that has a preset, until a workout has been logged today (a
 * second session that day starts empty, like any other). Null for an empty
 * workout.
 */
export function presetPlanForToday<P extends PlanRef>(
  plans: readonly P[],
  today: string,
  liftedToday: boolean,
): (P & { template_id: string }) | null {
  if (liftedToday) return null;
  const plan = plans.find((p) => p.scheduled_for === today && p.template_id != null);
  return (plan as (P & { template_id: string }) | undefined) ?? null;
}

/** What Start workout on Today does, when no workout is open. */
export type TodayStart<P> = { kind: 'preset'; plan: P } | { kind: 'program' } | { kind: 'empty' };

/**
 * A preset planned on the calendar for today wins: it was planned for that
 * day on purpose. Otherwise a program session that's due
 * (programSessionDue in src/domain/programs/plan.ts), otherwise an empty
 * workout. Either way it's the one Start button (Rhett, December 13, 2026).
 */
export function todayStart<P>(presetPlan: P | null, programDue: boolean): TodayStart<P> {
  if (presetPlan) return { kind: 'preset', plan: presetPlan };
  if (programDue) return { kind: 'program' };
  return { kind: 'empty' };
}

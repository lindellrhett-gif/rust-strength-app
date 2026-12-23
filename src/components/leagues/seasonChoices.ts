import { pickClockTitle } from '@/domain/leagues/names';
import { DRAFT_ROUND_CHOICES, PICK_SECONDS_CHOICES, SEASON_WEEK_CHOICES } from '@/domain/leagues/types';

/** What a league can be set to, as the new-league form and the league's settings both offer it. */
export const WEEK_CHOICES = SEASON_WEEK_CHOICES.map((value) => ({ value, label: `${value} weeks` }));
export const ROUND_CHOICES = DRAFT_ROUND_CHOICES.map((value) => ({ value, label: `${value}` }));
export const CLOCK_CHOICES = PICK_SECONDS_CHOICES.map((value) => ({ value, label: pickClockTitle(value) }));

export const weeksHelp = () => 'Week 1 is the Monday after the draft ends. One or two weeks of playoffs follow.';
export const roundsHelp = () => 'How many exercises each team drafts. Only one team can have each one.';

/** "6 weeks, then playoffs · 5 exercises each · 8 hours a pick" */
export function seasonLine(s: { season_weeks: number; draft_rounds: number; pick_seconds: number }): string {
  return `${s.season_weeks} weeks, then playoffs · ${s.draft_rounds} exercises each · ${pickClockTitle(s.pick_seconds)}`;
}

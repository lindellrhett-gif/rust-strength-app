/**
 * Leagues (migration 0067): the shapes the server returns and the numbers both
 * sides use. The rules, and why they are what they are, are in
 * store/LEAGUES.md. The server decides every score, lock and pick; the app
 * only shows them, and mirrors the few sums it needs to answer at once while
 * someone moves a goal.
 */

export type LeagueStatus = 'forming' | 'drafting' | 'active' | 'finished' | 'cancelled';

export type GoalKind = 'workouts' | 'sets' | 'muscles' | 'cardio' | 'distance' | 'steps' | 'rest';

export type GoalLevel = 'steady' | 'push' | 'stretch';

/** 'ex:<exercise id>' or 'act:<activity kind>'. */
export type DraftItem = string;

export type MatchKind = 'regular' | 'semi' | 'final' | 'third' | 'consolation';

export type MatchResult = 'win' | 'loss' | 'tie';

export const LEAGUE_MIN_TEAMS = 2;
export const LEAGUE_MAX_TEAMS = 12;
export const LEAGUE_MAX_OPEN = 5;
export const SEASON_WEEK_CHOICES = [4, 6, 8] as const;
export const DEFAULT_SEASON_WEEKS = 6;
export const DRAFT_ROUND_CHOICES = [3, 4, 5, 6] as const;
export const DEFAULT_DRAFT_ROUNDS = 5;
/** Seconds a pick may take. 0 = the server drafts for everyone at once. */
export const PICK_SECONDS_CHOICES = [28_800, 60, 0] as const;
export const DEFAULT_PICK_SECONDS = 28_800;

export const LINEUP_GOALS = 4;
export const LINEUP_STARTERS = 3;
/** What a goal's progress is worth, at most, before its bonus. */
export const GOAL_PROGRESS_POINTS = 15;
export const LEVEL_BONUS: Record<GoalLevel, number> = { steady: 5, push: 8, stretch: 11 };
/** A target this many times the usual is a push, and then a stretch. */
export const PUSH_AT = 1.1;
export const STRETCH_AT = 1.25;
export const STARTER_MAX_POINTS = 10;
export const CHEERS_A_WEEK = 3;

/** Bump when the sentence people agree to on the join screen changes. */
export const LEAGUE_CONSENT_VERSION = '1';

/** One of your leagues, as the Friends tab and the Leagues screen list it. */
export interface LeagueListItem {
  id: string;
  name: string;
  status: LeagueStatus;
  members: number;
  is_commissioner: boolean;
  my_team: string;
  season_weeks: number;
  total_weeks: number;
  /** 1-based; null before the first week. */
  week: number | null;
  start_date: string | null;
  /** Your place in the standings, once a week is final. */
  my_rank: number | null;
  wins: number;
  losses: number;
  ties: number;
  /** This week's matchup. Null outside the season, or while a playoff game isn't set yet. */
  matchup: {
    kind: MatchKind;
    my_points: number;
    /** Null when you play the league average. */
    opponent: string | null;
    opponent_points: number | null;
  } | null;
  /** You're on the clock in the draft. */
  my_turn: boolean;
  pick_deadline: string | null;
  /** This week's lineup is one the server made, and it isn't locked yet. */
  needs_lineup: boolean;
  /** The champion's team name, once finished. */
  champion: string | null;
  finished_at: string | null;
}

export interface LeagueInvite {
  league_id: string;
  name: string;
  /** Null when that account is gone. */
  invited_by: string | null;
  members: number;
  season_weeks: number;
  draft_rounds: number;
  pick_seconds: number;
  created_at: string;
}

export interface MyLeagues {
  leagues: LeagueListItem[];
  invites: LeagueInvite[];
  server_now: string;
}

/** What someone sees before they join, from an invite or a code. */
export interface LeaguePreview {
  id: string;
  name: string;
  commissioner: string | null;
  /** For reporting whoever runs it without joining first. */
  commissioner_id: string | null;
  teams: { team_name: string; username: string | null }[];
  season_weeks: number;
  draft_rounds: number;
  pick_seconds: number;
  already_in: boolean;
  full: boolean;
}

export interface RosterItem {
  item: DraftItem;
  name: string;
}

export interface LeagueMember {
  member_id: string;
  /** Null once they've left, and between two people where one blocked the other. */
  user_id: string | null;
  username: string | null;
  team_name: string;
  is_me: boolean;
  is_commissioner: boolean;
  status: 'active' | 'left';
  /** The week they took off, if any. */
  week_off: number | null;
  /** Their drafted exercises now, after any swaps. */
  roster: RosterItem[];
  final_rank: number | null;
}

export interface Standing {
  member_id: string;
  rank: number;
  wins: number;
  losses: number;
  ties: number;
  /** Points over the regular season's final weeks. */
  points: number;
}

export interface Matchup {
  week: number;
  kind: MatchKind;
  /** Order within the week. For semis, 1 is seeds 1 v 4 and 2 is 2 v 3. */
  slot: number;
  home: string;
  /** Null: the home team plays the league average (regular and consolation), or goes through (playoffs). */
  away: string | null;
  /** Set once the week is final. */
  home_points: number | null;
  /** The league average when `away` is null. */
  away_points: number | null;
  home_result: MatchResult | null;
  away_result: MatchResult | null;
  final: boolean;
}

export interface Cheer {
  id: string;
  week: number;
  from: string;
  to: string;
  /** A phrase id; see cheers.ts. */
  phrase: string;
  created_at: string;
}

/** One league: everything but this week's live points. */
export interface League {
  id: string;
  name: string;
  status: LeagueStatus;
  is_commissioner: boolean;
  my_member_id: string;
  /** Only while people can still join. */
  join_code: string | null;
  season_weeks: number;
  playoff_weeks: number;
  total_weeks: number;
  draft_rounds: number;
  pick_seconds: number;
  /** The Monday of week 1. */
  start_date: string | null;
  /** The week your own calendar is in: 0 before week 1, never past the last week. Null before the draft ends. */
  current_week: number | null;
  created_at: string;
  finished_at: string | null;
  server_now: string;
  members: LeagueMember[];
  /** Friends asked to join who haven't answered. Only while forming. */
  invites: { user_id: string; username: string; mine: boolean }[];
  standings: Standing[];
  schedule: Matchup[];
  /** Cheers from the last two weeks, newest first. */
  cheers: Cheer[];
  cheers_left: number;
  /** You can still swap an exercise this week. */
  swap_available: boolean;
  /** Your week off: the week it was taken for, or whether it can be taken or undone now. */
  week_off: { week: number | null; can_take: boolean; can_undo: boolean };
}

/** Everyone sees how far along a goal is. Only you see the numbers behind yours. */
export interface GoalScore {
  kind: GoalKind;
  level: GoalLevel;
  /** 0 to 100, whole. */
  percent: number;
  met: boolean;
  points: number;
  max_points: number;
  target?: number;
  usual?: number;
  actual?: number;
}

export interface StarterScore {
  item: DraftItem;
  name: string;
  points: number;
  /** Beat their own record on it (exercises), or did it on a second day (activities). */
  bonus: boolean;
  /** Yours only: working sets done, or minutes. */
  actual?: number;
}

export interface TeamWeek {
  member_id: string;
  points: number;
  week_off: boolean;
  left: boolean;
  goals: GoalScore[];
  starters: StarterScore[];
}

export interface LeagueWeek {
  league_id: string;
  week: number;
  /** Monday and Sunday, as dates. */
  start: string;
  end: string;
  final: boolean;
  /** When the scores stop moving. */
  final_at: string;
  server_now: string;
  teams: TeamWeek[];
}

/** What one kind of goal allows you this week. */
export interface GoalOption {
  kind: GoalKind;
  /** False for steps when daily steps aren't shared. */
  available: boolean;
  usual: number;
  min: number;
  max: number;
  /** Ready-made targets; a harder one is null when the limits leave no room for it. */
  steady: number;
  push: number | null;
  stretch: number | null;
}

export interface LineupGoal {
  kind: GoalKind;
  target: number;
}

/** Your lineup for one week, and what you can change it to. */
export interface LeagueLineup {
  league_id: string;
  week: number;
  start: string;
  end: string;
  locked: boolean;
  locks_at: string;
  server_now: string;
  week_off: boolean;
  /** 'set' by you, 'carried' over from last week, or 'auto' from your history. */
  source: 'set' | 'carried' | 'auto';
  /** With the level and usual each was set against, which stay while the goal does. */
  goals: (LineupGoal & { level: GoalLevel; usual: number })[];
  starters: DraftItem[];
  options: GoalOption[];
  roster: RosterItem[];
}

export interface DraftTeam {
  member_id: string;
  team_name: string;
  username: string | null;
  is_me: boolean;
  /** 1-based place in the first round. */
  position: number;
  autopilot: boolean;
  left: boolean;
}

export interface DraftPick {
  /** 1-based across the whole draft. */
  pick: number;
  member_id: string;
  item: DraftItem;
  name: string;
  /** The server picked it. */
  auto: boolean;
}

export interface LeagueDraft {
  league_id: string;
  name: string;
  /** 'drafting' until the last pick, then 'active'. */
  status: LeagueStatus;
  is_commissioner: boolean;
  my_member_id: string;
  rounds: number;
  pick_seconds: number;
  paused: boolean;
  /** 1-based; null once the draft is over. */
  current_pick: number | null;
  total_picks: number;
  /** Whose turn it is, and when the server picks for them. Null deadline while paused. */
  on_clock: string | null;
  deadline: string | null;
  server_now: string;
  teams: DraftTeam[];
  picks: DraftPick[];
  /** Yours, best first, without anything already taken. */
  queue: RosterItem[];
}

/** Something that can be drafted. */
export interface PoolItem {
  item: DraftItem;
  name: string;
  type: 'exercise' | 'activity';
  muscle: string | null;
  equipment: string | null;
  /** How many sessions you've done it in, over the last 12 weeks. */
  sessions: number;
}

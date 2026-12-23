import type { NamedMatchupSide, NamedMatchupSides } from '@/domain/leagues/standings';

/**
 * Who isn't playing this week and what the other side is up against instead,
 * or null when two teams are simply playing each other.
 */
export function matchupNote({ home, away }: NamedMatchupSides, myMemberId: string): string | null {
  const isMe = (side: NamedMatchupSide) => side.memberId === myMemberId;
  if (!away) {
    return isMe(home)
      ? 'You have no opponent this round, so you go straight through.'
      : `${home.name} has no opponent this round and goes straight through.`;
  }
  const average = "the league average, which is the average of the other teams' points this week.";
  const plays = (side: NamedMatchupSide) => (isMe(side) ? `You play ${average}` : `${side.name} plays ${average}`);
  // Points are only left out for a team that isn't playing (see matchupSides).
  const out = (side: NamedMatchupSide) => side.memberId != null && (side.note === 'Week off' || side.note === 'Left the league');
  const why = (side: NamedMatchupSide) =>
    isMe(side)
      ? "You took this week off, so it doesn't count for or against you."
      : side.note === 'Week off'
        ? `${side.name} took this week off.`
        : `${side.name} left the league.`;

  if (away.memberId == null) return out(home) ? why(home) : plays(home);
  const gone = [home, away].filter(out);
  if (gone.length === 0) return null;
  if (gone.length === 2) return gone.map(why).join(' ');
  return `${why(gone[0])} ${plays(gone[0] === home ? away : home)}`;
}

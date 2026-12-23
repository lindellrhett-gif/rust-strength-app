/** Noon, so no time zone or clock change can move the date. */
const atNoon = (date: string) => new Date(`${date}T12:00:00`);

const short = (date: string) => atNoon(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** "Dec 28 to Jan 3", from a week's Monday and Sunday. */
export function weekDates(start: string, end: string): string {
  return `${short(start)} to ${short(end)}`;
}

/** "Scores are final Tuesday", or "Tue, Jan 5" when that's more than a week off. The date stays on one line. */
export function finalText(finalAt: string, now: Date): string {
  const at = new Date(finalAt);
  const far = at.getTime() - now.getTime() > 7 * 86_400_000;
  const day = at.toLocaleDateString(
    undefined,
    far ? { weekday: 'short', month: 'short', day: 'numeric' } : { weekday: 'long' },
  );
  return `Scores are final ${day.replace(/ /g, '\u00a0')}`;
}

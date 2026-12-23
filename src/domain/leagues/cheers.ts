/**
 * What a cheer can say. A fixed list rather than free text, so there is
 * nothing to moderate. The ids are what the server stores and checks.
 */
export const CHEERS: { id: string; text: string }[] = [
  { id: 'good_luck', text: 'Good luck this week' },
  { id: 'bring_it', text: 'Bring it on' },
  { id: 'nice_work', text: 'Nice work' },
  { id: 'too_close', text: 'Too close to call' },
  { id: 'respect', text: 'Respect' },
  { id: 'rematch', text: 'Up for a rematch?' },
];

/** What a cheer says. One from a newer version of the app than this still reads as a cheer. */
export function cheerText(id: string): string {
  return CHEERS.find((c) => c.id === id)?.text ?? 'Cheers';
}

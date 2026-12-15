/**
 * Logbook mode: the Friends tab is hidden, for people who only want to log.
 *
 * A setting on the phone, like the rest alert and reminders. It hides a tab and
 * nothing else: what friends can see is still set under "Sharing with friends".
 */

export const LOGBOOK_MODE_KEY = 'logbook-mode';

/** Off unless the phone has stored exactly "on". */
export function parseLogbookMode(raw: string | null): boolean {
  return raw === 'on';
}

export function serializeLogbookMode(on: boolean): string {
  return on ? 'on' : 'off';
}

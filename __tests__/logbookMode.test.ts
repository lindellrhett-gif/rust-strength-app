import { parseLogbookMode, serializeLogbookMode } from '@/domain/logbookMode';

describe('logbook mode', () => {
  it('is off unless the phone stored "on"', () => {
    expect(parseLogbookMode(null)).toBe(false);
    expect(parseLogbookMode('off')).toBe(false);
    expect(parseLogbookMode('true')).toBe(false);
    expect(parseLogbookMode('on')).toBe(true);
  });

  it('round-trips', () => {
    expect(parseLogbookMode(serializeLogbookMode(true))).toBe(true);
    expect(parseLogbookMode(serializeLogbookMode(false))).toBe(false);
  });
});

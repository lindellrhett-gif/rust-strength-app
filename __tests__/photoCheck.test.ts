/**
 * The automatic photo check's pure parts (supabase/functions/_shared/photoCheck.ts):
 * reading Claude's verdict, the request the app sends, and the limits that
 * must match migration 0054.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  PHOTO_CATEGORIES,
  PHOTO_CHECKS_PER_DAY,
  PHOTO_CHECK_MAX_BYTES,
  PHOTO_CHECK_MODEL,
  PHOTO_VERDICT_SCHEMA,
  bytesToBase64,
  looksLikeJpeg,
  readCheckRequest,
  readVerdict,
} from '../supabase/functions/_shared/photoCheck';
import { PHOTO_MAX_BYTES } from '@/domain/workoutPhoto';

const answer = (text: string, stop_reason: string | null = 'end_turn') => ({
  stop_reason,
  content: [{ type: 'text', text }],
});

describe('readVerdict', () => {
  it('approves a plain yes', () => {
    expect(readVerdict(answer('{"allowed":true,"category":"ok"}'))).toEqual({ verdict: 'approved', category: 'ok' });
  });

  it('refuses with the category given', () => {
    expect(readVerdict(answer('{"allowed":false,"category":"nudity_or_sexual"}'))).toEqual({
      verdict: 'refused',
      category: 'nudity_or_sexual',
    });
  });

  it('refuses a mixed answer either way round', () => {
    expect(readVerdict(answer('{"allowed":true,"category":"drugs"}')).verdict).toBe('refused');
    expect(readVerdict(answer('{"allowed":false,"category":"ok"}'))).toEqual({ verdict: 'refused', category: 'other' });
  });

  it('counts the safety system declining as refused', () => {
    expect(readVerdict({ stop_reason: 'refusal', content: [] })).toEqual({ verdict: 'refused', category: 'declined' });
  });

  it('throws on an answer it can’t read, so the check fails rather than passes', () => {
    expect(() => readVerdict(answer('yes it is fine'))).toThrow();
    expect(() => readVerdict(answer('{"allowed":"true","category":"ok"}'))).toThrow();
    expect(() => readVerdict(answer('{"allowed":true,"category":"fine"}'))).toThrow();
    expect(() => readVerdict(answer('{"allowed":true,"category":"ok"}', 'max_tokens'))).toThrow();
    expect(() => readVerdict(answer(''))).toThrow();
    expect(() => readVerdict(answer('null'))).toThrow();
  });

  it('ignores anything but text blocks', () => {
    expect(
      readVerdict({
        stop_reason: 'end_turn',
        content: [{ type: 'thinking' }, { type: 'text', text: '{"allowed":true,"category":"ok"}' }],
      }).verdict,
    ).toBe('approved');
  });
});

describe('readCheckRequest', () => {
  const good = { workoutId: '0b7c1f2e-3a4d-4e5f-8a9b-0c1d2e3f4a5b', path: 'u/w_abc.jpg', width: 1200, height: 1600 };
  it('takes a well-formed request', () => {
    expect(readCheckRequest(good)).toEqual(good);
  });
  it('turns down anything else', () => {
    expect(readCheckRequest(null)).toBeNull();
    expect(readCheckRequest({ ...good, workoutId: 'nope' })).toBeNull();
    expect(readCheckRequest({ ...good, path: 'x'.repeat(201) })).toBeNull();
    expect(readCheckRequest({ ...good, width: 0 })).toBeNull();
    expect(readCheckRequest({ ...good, height: 5000 })).toBeNull();
    expect(readCheckRequest({ ...good, width: 12.5 })).toBeNull();
    expect(readCheckRequest({ ...good, width: '1200' })).toBeNull();
  });
});

describe('bytes', () => {
  it('knows a JPEG by its first bytes', () => {
    expect(looksLikeJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe(true);
    expect(looksLikeJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0]))).toBe(false);
    expect(looksLikeJpeg(new Uint8Array([0xff, 0xd8]))).toBe(false);
  });

  it('base64-encodes a 2 MB photo in one piece', () => {
    const bytes = new Uint8Array(PHOTO_CHECK_MAX_BYTES).map((_, i) => i % 256);
    expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
  });
});

describe('limits and schema', () => {
  const sql = readFileSync(join(__dirname, '../supabase/migrations/0054_workout_photos.sql'), 'utf8');

  it('caps checks a day as the migration does', () => {
    expect(sql).toMatch(new RegExp(`photo_checks_per_day\\(\\)\\s+returns int language sql immutable as \\$\\$ select ${PHOTO_CHECKS_PER_DAY} \\$\\$`));
  });

  it('takes files as big as the app sends', () => {
    expect(PHOTO_CHECK_MAX_BYTES).toBe(PHOTO_MAX_BYTES);
  });

  it('asks for every category it can read, and fits the table', () => {
    expect(PHOTO_VERDICT_SCHEMA.properties.category.enum).toEqual([...PHOTO_CATEGORIES]);
    for (const c of [...PHOTO_CATEGORIES, 'declined']) expect(c).toMatch(/^[a-z_]{1,40}$/);
  });

  it('uses the low-cost model', () => {
    expect(PHOTO_CHECK_MODEL).toBe('claude-haiku-5-5');
  });
});

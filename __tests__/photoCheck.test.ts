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
  cleanJpeg,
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
  const good = {
    workoutId: '0b7c1f2e-3a4d-4e5f-8a9b-0c1d2e3f4a5b',
    uploadPath: '11111111-1111-4111-8111-111111111111/a1b2c3d4e5f6.jpg',
  };
  it('takes a well-formed request', () => {
    expect(readCheckRequest(good)).toEqual(good);
  });
  it('turns down anything else', () => {
    expect(readCheckRequest(null)).toBeNull();
    expect(readCheckRequest({ ...good, workoutId: 'nope' })).toBeNull();
    expect(readCheckRequest({ ...good, uploadPath: '../x.jpg' })).toBeNull();
    expect(readCheckRequest({ ...good, uploadPath: `${good.workoutId}/short.jpg` })).toBeNull();
    expect(readCheckRequest({ ...good, uploadPath: 'x'.repeat(201) })).toBeNull();
    expect(readCheckRequest({ workoutId: good.workoutId })).toBeNull();
  });
});

describe('cleanJpeg', () => {
  const seg = (marker: number, payload: number[]) => [0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload];
  const ascii = (t: string) => [...t].map((c) => c.charCodeAt(0));
  const jfif = seg(0xe0, [...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  const exif = seg(0xe1, [...ascii('Exif'), 0, 0, ...ascii('GPS 44.97 -93.26')]);
  const icc = seg(0xe2, [...ascii('ICC_PROFILE'), 0, 1, 1, 9, 9]);
  const otherApp2 = seg(0xe2, [...ascii('MPF'), 0, 7]);
  const comment = seg(0xfe, ascii('taken at home'));
  const dqt = seg(0xdb, [0, ...new Array(64).fill(1)]);
  const sof = (w: number, h: number) => seg(0xc0, [8, h >> 8, h & 0xff, w >> 8, w & 0xff, 1, 1, 0x11, 0]);
  const dht = seg(0xc4, [0, ...new Array(16).fill(0)]);
  const sos = seg(0xda, [1, 1, 0, 0, 63, 0]);
  // Scan data with a stuffed byte and a restart marker in it.
  const scan = [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56];
  const eoi = [0xff, 0xd9];
  const jpeg = (...parts: number[][]) => new Uint8Array(parts.flat());

  it('takes out EXIF, XMP-style APP segments and comments, and keeps the image', () => {
    const input = jpeg([0xff, 0xd8], jfif, exif, icc, otherApp2, comment, dqt, sof(1200, 1600), dht, sos, scan, eoi, ascii('trailing'));
    const out = cleanJpeg(input);
    expect(out).not.toBeNull();
    expect(out!.width).toBe(1200);
    expect(out!.height).toBe(1600);
    expect(Array.from(out!.bytes)).toEqual(
      Array.from(jpeg([0xff, 0xd8], jfif, icc, dqt, sof(1200, 1600), dht, sos, scan, eoi)),
    );
    expect(Buffer.from(out!.bytes).includes('GPS')).toBe(false);
    expect(Buffer.from(out!.bytes).includes('taken at home')).toBe(false);
  });

  it('keeps a progressive JPEG’s later scans and tables', () => {
    const input = jpeg([0xff, 0xd8], sof(10, 10), dht, sos, scan, dht, exif, sos, scan, eoi);
    const out = cleanJpeg(input)!;
    expect(Array.from(out.bytes)).toEqual(Array.from(jpeg([0xff, 0xd8], sof(10, 10), dht, sos, scan, dht, sos, scan, eoi)));
  });

  it('turns down anything that isn’t a whole JPEG of a sensible size', () => {
    expect(cleanJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(cleanJpeg(jpeg([0xff, 0xd8], sof(10, 10), sos, scan))).toBeNull(); // no end
    expect(cleanJpeg(jpeg([0xff, 0xd8], sos, scan, eoi))).toBeNull(); // no size
    expect(cleanJpeg(jpeg([0xff, 0xd8], sof(5000, 10), sos, scan, eoi))).toBeNull();
    expect(cleanJpeg(jpeg([0xff, 0xd8], [0xff, 0xe1, 0x40, 0x00, 1, 2]))).toBeNull(); // segment runs off the end
  });
});

describe('bytes', () => {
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

/**
 * The automatic photo check's pure parts (supabase/functions/_shared/photoCheck.ts):
 * reading Claude's verdict, the request the app sends, and the limits that
 * must match migration 0054.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import jpegJs from 'jpeg-js';

import {
  PHOTO_CATEGORIES,
  PHOTO_CHECKS_PER_DAY,
  PHOTO_CHECK_MAX_BYTES,
  PHOTO_CHECK_MODEL,
  PHOTO_VERDICT_SCHEMA,
  bytesToBase64,
  inspectJpeg,
  normalizeJpeg,
  orientPixels,
  readCheckRequest,
  readVerdict,
  type JpegCodec,
} from '../supabase/functions/_shared/photoCheck';
import { PHOTO_CHECK_NOTICE_VERSION, PHOTO_MAX_BYTES } from '@/domain/workoutPhoto';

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

  it('takes only the exact shape: one text block, two keys', () => {
    expect(() => readVerdict(answer('{"allowed":true,"category":"ok","note":"x"}'))).toThrow();
    expect(() => readVerdict(answer('[true,"ok"]'))).toThrow();
    expect(() =>
      readVerdict({
        stop_reason: 'end_turn',
        content: [
          { type: 'text', text: '{"allowed":true,' },
          { type: 'text', text: '"category":"ok"}' },
        ],
      }),
    ).toThrow();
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

describe('normalizeJpeg', () => {
  const codec = jpegJs as unknown as JpegCodec;
  const seg = (marker: number, payload: number[]) => [0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload];
  const ascii = (t: string) => [...t].map((c) => c.charCodeAt(0));
  /** A real JPEG of one colour, from jpeg-js. */
  const solid = (w: number, h: number, rgb: [number, number, number]) => {
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < data.length; i += 4) data.set([...rgb, 255], i);
    return new Uint8Array(jpegJs.encode({ data, width: w, height: h }, 90).data);
  };
  /** That JPEG with segments put in after its start marker. */
  const withSegments = (img: Uint8Array, ...segments: number[][]) =>
    new Uint8Array([0xff, 0xd8, ...segments.flat(), ...img.subarray(2)]);
  const has = (bytes: Uint8Array, needle: number[] | string) =>
    Buffer.from(bytes).includes(Buffer.from(typeof needle === 'string' ? ascii(needle) : needle));
  /** An EXIF APP1 with only an orientation tag, little-endian. */
  const exifOrientation = (o: number) =>
    seg(0xe1, [...ascii('Exif'), 0, 0, 0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, o, 0, 0, 0, 0, 0, 0, 0, ...ascii('GPS 44.97')]);

  it('re-encodes from the pixels: no metadata, comments or trailing data survive', () => {
    const red = solid(32, 32, [220, 20, 20]);
    const input = new Uint8Array([
      ...withSegments(red, exifOrientation(1), seg(0xfe, ascii('taken at home'))),
      ...ascii('trailing'),
    ]);
    const out = normalizeJpeg(input, codec)!;
    expect(out).not.toBeNull();
    expect([out.width, out.height]).toEqual([32, 32]);
    expect(has(out.bytes, 'GPS')).toBe(false);
    expect(has(out.bytes, 'taken at home')).toBe(false);
    expect(has(out.bytes, 'trailing')).toBe(false);
    const pixel = jpegJs.decode(out.bytes, { useTArray: true }).data;
    expect(pixel[0]).toBeGreaterThan(180);
    expect(pixel[2]).toBeLessThan(60);
  });

  it('drops a whole second picture hidden in a thumbnail, APP14 or an ICC-looking APP2', () => {
    const red = solid(32, 32, [220, 20, 20]);
    const blue = solid(32, 32, [20, 20, 220]);
    const jfxx = seg(0xe0, [...ascii('JFXX'), 0, 0x10, ...blue]);
    const adobe = seg(0xee, [...ascii('Adobe'), 0, 100, 0, 0, 0, 0, 1, ...ascii('MARKER14')]);
    const icc = seg(0xe2, [...ascii('ICC_PROFILE'), 0, 1, 1, ...ascii('MARKER2')]);
    const out = normalizeJpeg(withSegments(red, jfxx, adobe, icc), codec)!;
    expect(out).not.toBeNull();
    expect(has(out.bytes, Array.from(blue.subarray(0, 64)))).toBe(false);
    expect(has(out.bytes, 'MARKER14')).toBe(false);
    expect(has(out.bytes, 'MARKER2')).toBe(false);
    expect(has(out.bytes, 'JFXX')).toBe(false);
  });

  it('turns the picture upright, as its EXIF says', () => {
    const wide = solid(40, 20, [20, 200, 20]);
    const out = normalizeJpeg(withSegments(wide, exifOrientation(6)), codec)!;
    expect([out.width, out.height]).toEqual([20, 40]);
    expect(inspectJpeg(withSegments(wide, exifOrientation(6)))!.orientation).toBe(6);
  });

  it('turns pixels each of the eight ways', () => {
    // 2 x 1: a then b.
    const img = { width: 2, height: 1, data: new Uint8Array([1, 0, 0, 255, 2, 0, 0, 255]) };
    const first = (o: number) => Array.from(orientPixels(img, o).data.filter((_, i) => i % 4 === 0));
    expect(first(1)).toEqual([1, 2]);
    expect(first(2)).toEqual([2, 1]);
    expect(first(3)).toEqual([2, 1]);
    expect(first(4)).toEqual([1, 2]);
    expect(orientPixels(img, 6).width).toBe(1);
    expect(first(5)).toEqual([1, 2]);
    expect(first(6)).toEqual([1, 2]);
    expect(first(7)).toEqual([2, 1]);
    expect(first(8)).toEqual([2, 1]);
  });

  it('turns down anything that isn’t one whole, readable JPEG of a sensible size', () => {
    const red = solid(16, 16, [220, 20, 20]);
    const sof = (w: number, h: number) => seg(0xc0, [8, h >> 8, h & 0xff, w >> 8, w & 0xff, 1, 1, 0x11, 0]);
    const eoi = [0xff, 0xd9];
    expect(normalizeJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), codec)).toBeNull();
    expect(normalizeJpeg(red.subarray(0, red.length - 2), codec)).toBeNull(); // no end
    expect(normalizeJpeg(new Uint8Array([0xff, 0xd8, ...sof(10, 10), ...eoi]), codec)).toBeNull(); // no scan
    expect(normalizeJpeg(withSegments(red, sof(5000, 10)), codec)).toBeNull(); // two frames
    expect(normalizeJpeg(withSegments(red, [0xff, 0xe1, 0x40, 0x00, 1, 2]), codec)).toBeNull(); // runs off the end
    const big = new Uint8Array(red);
    // The frame says 5000 wide.
    const at = Buffer.from(big).indexOf(Buffer.from([0xff, 0xc0]));
    big[at + 7] = 5000 >> 8;
    big[at + 8] = 5000 & 0xff;
    expect(normalizeJpeg(big, codec)).toBeNull();
    // A frame size that doesn't match the pixels.
    const wrong = new Uint8Array(red);
    wrong[at + 8] = 17;
    expect(normalizeJpeg(wrong, codec)).toBeNull();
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

  it('asks for the notice version the migration expects', () => {
    expect(sql).toMatch(new RegExp(`photo_check_notice\\(\\)\\s+returns int language sql immutable as \\$\\$ select ${PHOTO_CHECK_NOTICE_VERSION} \\$\\$`));
  });

  it('uses the low-cost model', () => {
    expect(PHOTO_CHECK_MODEL).toBe('claude-haiku-5-5');
  });
});

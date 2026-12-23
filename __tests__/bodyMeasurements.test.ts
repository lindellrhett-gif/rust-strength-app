import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  MEASUREMENTS,
  defaultComparison,
  daysWithPose,
  formatMeasurement,
  formatMeasurementChange,
  latestByKind,
  lengthUnitFor,
  measurementIn,
  measurementSeries,
  measurementUnit,
  parseMeasurement,
  photoFor,
  type Measurement,
  type ProgressPhoto,
} from '../src/domain/bodyMeasurements';

describe('units', () => {
  it('follows the weight unit: inches with pounds, centimetres with kilograms', () => {
    expect(lengthUnitFor('lb')).toBe('in');
    expect(lengthUnitFor('kg')).toBe('cm');
    expect(measurementUnit('waist', 'lb')).toBe('in');
    expect(measurementUnit('body_fat', 'lb')).toBe('%');
  });

  it('shows stored centimetres in the person’s unit', () => {
    expect(measurementIn('waist', 82.55, 'lb')).toBe(32.5);
    expect(measurementIn('waist', 82.55, 'kg')).toBe(82.6);
    expect(measurementIn('body_fat', 18.24, 'lb')).toBe(18.2);
    expect(formatMeasurement('waist', 82.55, 'lb')).toBe('32.5 in');
    expect(formatMeasurement('body_fat', 18.2, 'kg')).toBe('18.2%');
  });

  it('signs a change', () => {
    expect(formatMeasurementChange('waist', -2.54, 'lb')).toBe('−1 in');
    expect(formatMeasurementChange('chest', 1.04, 'kg')).toBe('+1 cm');
    expect(formatMeasurementChange('body_fat', 0.01, 'kg')).toBe('0%');
  });
});

describe('parseMeasurement', () => {
  it('stores inches as centimetres that read back the same', () => {
    for (const typed of ['28', '32', '32.5', '41.3', '33,5']) {
      const stored = parseMeasurement('waist', typed, 'lb');
      expect(stored).not.toBeNull();
      expect(measurementIn('waist', stored!, 'lb')).toBe(Number(typed.replace(',', '.')));
    }
    // 14 in is too small for a waist.
    expect(parseMeasurement('waist', '14', 'lb')).toBeNull();
    expect(parseMeasurement('arm_left', '14.3', 'lb')).toBe(36.32);
    expect(measurementIn('arm_left', 36.32, 'lb')).toBe(14.3);
  });

  it('takes centimetres and percentages as they are', () => {
    expect(parseMeasurement('neck', '38.5', 'kg')).toBe(38.5);
    expect(parseMeasurement('body_fat', '18.2', 'lb')).toBe(18.2);
  });

  it('refuses blanks, nonsense and slipped digits', () => {
    expect(parseMeasurement('waist', '', 'kg')).toBeNull();
    expect(parseMeasurement('waist', 'abc', 'kg')).toBeNull();
    expect(parseMeasurement('waist', '-80', 'kg')).toBeNull();
    expect(parseMeasurement('waist', '820', 'kg')).toBeNull();
    expect(parseMeasurement('body_fat', '0.5', 'kg')).toBeNull();
    expect(parseMeasurement('body_fat', '180', 'kg')).toBeNull();
  });

  it('keeps every kind inside the database’s own bounds (0065)', () => {
    for (const m of MEASUREMENTS) {
      if (m.kind === 'body_fat') {
        expect(m.min).toBeGreaterThanOrEqual(1);
        expect(m.max).toBeLessThanOrEqual(75);
      } else {
        expect(m.min).toBeGreaterThanOrEqual(10);
        expect(m.max).toBeLessThanOrEqual(300);
      }
    }
  });

  it('lists the same kinds as the table', () => {
    const sql = readFileSync(join(__dirname, '../supabase/migrations/0065_body_measurements.sql'), 'utf8');
    const list = /kind in \(([^)]*)\)/.exec(sql)?.[1] ?? '';
    const kinds = [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
    expect(kinds).toEqual(MEASUREMENTS.map((m) => m.kind).sort());
  });
});

const entries: Measurement[] = [
  { measuredOn: '2026-11-01', kind: 'waist', value: 86 },
  { measuredOn: '2026-12-01', kind: 'waist', value: 84 },
  { measuredOn: '2026-11-15', kind: 'waist', value: 85 },
  { measuredOn: '2026-11-15', kind: 'body_fat', value: 20 },
];

describe('latestByKind', () => {
  it('finds the newest value of each kind and the one before it', () => {
    const latest = latestByKind(entries);
    expect(latest.get('waist')?.latest.value).toBe(84);
    expect(latest.get('waist')?.previous?.value).toBe(85);
    expect(latest.get('body_fat')?.previous).toBeNull();
    expect(latest.has('chest')).toBe(false);
  });
});

describe('measurementSeries', () => {
  it('is one kind, oldest first, in the person’s unit', () => {
    const series = measurementSeries(entries, 'waist', 'kg');
    expect(series.points.map((p) => p.date)).toEqual(['2026-11-01', '2026-11-15', '2026-12-01']);
    expect(series.points.map((p) => p.value)).toEqual([86, 85, 84]);
    expect(series.latest).toBe(84);
    expect(series.change).toBe(-2);
    expect(measurementSeries(entries, 'waist', 'lb').points[0].value).toBe(33.9);
  });

  it('is empty for a kind never measured', () => {
    expect(measurementSeries(entries, 'neck', 'kg').points).toEqual([]);
  });
});

const photo = (takenOn: string, pose: ProgressPhoto['pose']): ProgressPhoto => ({
  id: `${takenOn}-${pose}`,
  takenOn,
  pose,
  path: `u/${takenOn}${pose}.jpg`,
  width: 1200,
  height: 1600,
  url: null,
});

describe('progress photos', () => {
  const photos = [photo('2026-10-01', 'front'), photo('2026-12-01', 'front'), photo('2026-11-01', 'front'), photo('2026-11-01', 'side')];

  it('lists the days with a pose, newest first', () => {
    expect(daysWithPose(photos, 'front')).toEqual(['2026-12-01', '2026-11-01', '2026-10-01']);
    expect(daysWithPose(photos, 'back')).toEqual([]);
  });

  it('compares the oldest with the newest at first', () => {
    expect(defaultComparison(photos, 'front')).toEqual({ before: '2026-10-01', after: '2026-12-01' });
    expect(defaultComparison(photos, 'side')).toBeNull();
  });

  it('finds the photo for a day and pose', () => {
    expect(photoFor(photos, '2026-11-01', 'side')?.id).toBe('2026-11-01-side');
    expect(photoFor(photos, '2026-11-01', 'back')).toBeNull();
  });
});

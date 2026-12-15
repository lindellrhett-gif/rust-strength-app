import {
  DEFAULT_PLATE_SETUP,
  formatPerSide,
  isLoadable,
  loadPlates,
  nearestLoadable,
  parsePlateSetup,
  platesOf,
  plateSetupKey,
  serializePlateSetup,
} from '@/domain/plates';

const lb = platesOf(DEFAULT_PLATE_SETUP.lb);
const kg = platesOf(DEFAULT_PLATE_SETUP.kg);

describe('loadPlates', () => {
  it('loads each side largest plate first', () => {
    expect(loadPlates(225, 45, lb)).toEqual({ exact: { total: 225, perSide: [45, 45] }, lower: null, higher: null });
    expect(loadPlates(185, 45, lb).exact!.perSide).toEqual([45, 25]);
    expect(loadPlates(315, 45, lb).exact!.perSide).toEqual([45, 45, 45]);
    expect(loadPlates(140, 45, lb).exact!.perSide).toEqual([45, 2.5]);
    expect(loadPlates(100, 20, kg).exact!.perSide).toEqual([25, 15]);
    expect(loadPlates(102.5, 20, kg).exact!.perSide).toEqual([25, 15, 1.25]);
  });

  it('is just the bar at the bar weight', () => {
    expect(loadPlates(45, 45, lb).exact).toEqual({ total: 45, perSide: [] });
  });

  it('gives the nearest totals either side when it cannot be made', () => {
    const r = loadPlates(187, 45, lb);
    expect(r.exact).toBeNull();
    expect(r.lower).toEqual({ total: 185, perSide: [45, 25] });
    expect(r.higher).toEqual({ total: 190, perSide: [45, 25, 2.5] });
    const k = loadPlates(101, 20, kg);
    expect(k.lower!.total).toBe(100);
    expect(k.higher!.total).toBe(102.5);
  });

  it('offers the empty bar for anything lighter than it', () => {
    expect(loadPlates(30, 45, lb)).toEqual({ exact: null, lower: null, higher: { total: 45, perSide: [] } });
  });

  it('finds a load that largest-first alone would miss', () => {
    // No 45s, 5s or 2.5s: 145 is 25 + 25 a side, though 35 is the largest plate.
    const plates = platesOf({ bar: 45, plates: [35, 25, 10] });
    expect(loadPlates(145, 45, plates).exact!.perSide).toEqual([25, 25]);
  });

  it('uses only the pairs there are', () => {
    // One pair of 45s and three 10s (one pair, one spare).
    const plates = [{ weight: 45, count: 2 }, { weight: 10, count: 3 }];
    expect(loadPlates(155, 45, plates).exact!.perSide).toEqual([45, 10]);
    const r = loadPlates(175, 45, plates);
    expect(r.exact).toBeNull();
    expect(r.lower!.total).toBe(155);
    expect(r.higher).toBeNull();
  });

  it('merges repeated sizes and skips nonsense', () => {
    const plates = [{ weight: 45, count: 2 }, { weight: 45, count: 2 }, { weight: 0 }, { weight: -5 }, { weight: NaN }];
    expect(loadPlates(225, 45, plates).exact!.perSide).toEqual([45, 45]);
  });

  it('with no plates, only the bar loads', () => {
    expect(loadPlates(45, 45, []).exact!.total).toBe(45);
    const r = loadPlates(100, 45, []);
    expect(r.lower!.total).toBe(45);
    expect(r.higher).toBeNull();
  });

  it('copes with nonsense input', () => {
    expect(loadPlates(NaN, 45, lb)).toEqual({ exact: null, lower: null, higher: null });
    expect(loadPlates(100, -1, lb)).toEqual({ exact: null, lower: null, higher: null });
  });

  it('handles a heavy total quickly', () => {
    const r = loadPlates(1005, 45, lb);
    expect(r.exact!.perSide.reduce((a, b) => a + b, 0)).toBe(480);
  });
});

describe('nearestLoadable', () => {
  it('takes the closer side, the lighter one on a tie', () => {
    expect(nearestLoadable(188, 45, lb)!.total).toBe(190);
    expect(nearestLoadable(186, 45, lb)!.total).toBe(185);
    expect(nearestLoadable(187.5, 45, lb)!.total).toBe(185);
    expect(nearestLoadable(10, 45, lb)!.total).toBe(45);
  });
});

describe('isLoadable', () => {
  it('is true only for totals the setup makes exactly', () => {
    expect(isLoadable(102.5, DEFAULT_PLATE_SETUP.kg)).toBe(true);
    expect(isLoadable(101, DEFAULT_PLATE_SETUP.kg)).toBe(false);
    expect(isLoadable(185, DEFAULT_PLATE_SETUP.lb)).toBe(true);
    expect(isLoadable(182.5, DEFAULT_PLATE_SETUP.lb)).toBe(false);
    expect(isLoadable(30, DEFAULT_PLATE_SETUP.lb)).toBe(false);
  });
});

describe('formatPerSide', () => {
  it('keeps fractional plates exact', () => {
    expect(formatPerSide([25, 1.25])).toBe('25 · 1.25');
  });
});

describe('the saved setup', () => {
  it('has a key per unit', () => {
    expect(plateSetupKey('lb')).not.toBe(plateSetupKey('kg'));
  });

  it('starts from the unit defaults', () => {
    expect(parsePlateSetup(null, 'lb')).toEqual({ bar: 45, plates: [45, 35, 25, 10, 5, 2.5] });
    expect(parsePlateSetup(null, 'kg')).toEqual({ bar: 20, plates: [25, 20, 15, 10, 5, 2.5, 1.25] });
  });

  it('round-trips', () => {
    const setup = { bar: 35, plates: [25, 10, 2.5] };
    expect(parsePlateSetup(serializePlateSetup(setup), 'lb')).toEqual(setup);
  });

  it('keeps only sizes offered for the unit, largest first', () => {
    expect(parsePlateSetup(JSON.stringify({ bar: 20, plates: [1.25, 25, 7, 45] }), 'kg')).toEqual({
      bar: 20,
      plates: [25, 1.25],
    });
  });

  it('falls back for anything broken', () => {
    expect(parsePlateSetup('not json', 'lb')).toEqual(DEFAULT_PLATE_SETUP.lb);
    expect(parsePlateSetup(JSON.stringify({ bar: -3 }), 'lb')).toEqual(DEFAULT_PLATE_SETUP.lb);
    expect(parsePlateSetup(JSON.stringify({ bar: 'x', plates: 'y' }), 'kg')).toEqual(DEFAULT_PLATE_SETUP.kg);
  });

  it('never hands out the defaults themselves to be changed', () => {
    expect(parsePlateSetup(null, 'lb').plates).not.toBe(DEFAULT_PLATE_SETUP.lb.plates);
  });
});

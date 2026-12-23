import { canPlanOn, presetPlanForToday, presetPlansFrom, todayStart } from '../src/domain/planning';

describe('which days can be planned', () => {
  const today = '2026-10-10';

  it('allows today and any day after it', () => {
    expect(canPlanOn('2026-10-10', today)).toBe(true);
    expect(canPlanOn('2026-10-11', today)).toBe(true);
    expect(canPlanOn('2027-01-01', today)).toBe(true);
  });

  it('refuses a day that has already passed', () => {
    expect(canPlanOn('2026-10-09', today)).toBe(false);
    expect(canPlanOn('2025-12-31', today)).toBe(false);
  });
});

describe('what Start workout loads on Today', () => {
  const today = '2026-12-14';
  const plans = [
    { id: '1', scheduled_for: '2026-12-13', template_id: 't0', title: 'Legs' },
    { id: '2', scheduled_for: today, template_id: null, title: 'Cardio' },
    { id: '3', scheduled_for: today, template_id: 't1', title: 'Push day' },
    { id: '4', scheduled_for: today, template_id: 't2', title: 'Pull day' },
  ];

  it('is the first preset planned for today', () => {
    expect(presetPlanForToday(plans, today, false)?.id).toBe('3');
  });

  it('is nothing once a workout is logged today, or with no preset planned', () => {
    expect(presetPlanForToday(plans, today, true)).toBeNull();
    expect(presetPlanForToday(plans, '2026-12-15', false)).toBeNull();
    expect(presetPlanForToday([plans[1]], today, false)).toBeNull();
  });
});

describe('a preset planned for today, or the program', () => {
  it('a preset planned for today wins over a program session', () => {
    expect(todayStart({ id: 'p' }, true)).toEqual({ kind: 'preset', plan: { id: 'p' } });
  });

  it('otherwise the program session, when one is due', () => {
    expect(todayStart(null, true)).toEqual({ kind: 'program' });
  });

  it('otherwise an empty workout', () => {
    expect(todayStart(null, false)).toEqual({ kind: 'empty' });
  });
});

describe('presets that would hold a new program back', () => {
  const today = '2026-12-14';
  const plans = [
    { id: 'past', scheduled_for: '2026-12-13', template_id: 't0', title: 'Legs' },
    { id: 'today', scheduled_for: today, template_id: 't1', title: 'Push day' },
    { id: 'note', scheduled_for: '2026-12-15', template_id: null, title: 'Cardio' },
    { id: 'later', scheduled_for: '2026-12-20', template_id: 't2', title: 'Pull day' },
  ];

  it('are the presets planned from today on', () => {
    expect(presetPlansFrom(plans, today).map((p) => p.id)).toEqual(['today', 'later']);
  });

  it('leave out past days and plans with no preset, which never load ahead of a program', () => {
    expect(presetPlansFrom(plans, '2026-12-21')).toEqual([]);
    expect(presetPlansFrom([plans[2]], today)).toEqual([]);
  });

  it('once taken off, a due program session is what Start loads', () => {
    const left = plans.filter((p) => !presetPlansFrom(plans, today).includes(p));
    expect(todayStart(presetPlanForToday(left, today, false), true)).toEqual({ kind: 'program' });
  });
});

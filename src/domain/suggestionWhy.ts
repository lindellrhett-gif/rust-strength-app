/**
 * "Why this weight?": the next-set suggestion explained in a few plain lines,
 * from the user's own sets. Pure, no I/O.
 *
 * Everything said here comes from the `basis` the recommender returns
 * (src/domain/recommender.ts), which records only the steps that actually
 * changed the number. A reason the code didn't apply is never given.
 */

import {
  HOLD_RESERVE_FRACTION,
  HOLD_STEP_SECONDS,
  MAX_EFFECTIVE_REPS,
  MAX_REP_JUMP,
  MAX_STEP_CHANGE,
  type AssistedRecommendation,
  type DurationRecommendation,
  type LoggedSet,
  type ProgramBasis,
  type Recommendation,
  type RepsRecommendation,
  repsInReserve,
} from './recommender';
import { formatHold } from './loadType';

export type WhyInput =
  | { kind: 'weighted'; rec: Recommendation }
  | { kind: 'assisted'; rec: AssistedRecommendation }
  | { kind: 'reps'; rec: RepsRecommendation; addedWeight: number }
  | { kind: 'hold'; rec: DurationRecommendation; addedWeight: number };

export interface WhyContext {
  unit: string;
  /** How a set's day reads: "today", "yesterday", "Dec 12, 2026". */
  formatDay: (when: string | number | Date) => string;
  /** A machine's name, for sets converted from another machine. */
  machineLabel?: (id: string) => string;
  /** The rep range is this workout's preset's, not the one in Profile. */
  rangeFromPreset?: boolean;
}

/** The toggle's label for each kind of suggestion. */
export const WHY_LABEL: Record<WhyInput['kind'], string> = {
  weighted: 'Why this weight?',
  assisted: 'Why this assistance?',
  reps: 'Why this many reps?',
  hold: 'Why this time?',
};

/** 2 to 4 short lines, or none when there is no suggestion to explain. */
export function explainSuggestion(input: WhyInput, ctx: WhyContext): string[] {
  switch (input.kind) {
    case 'weighted':
    case 'assisted':
      return explainLoad(input, ctx);
    case 'reps':
      return explainReps(input.rec, input.addedWeight, ctx);
    case 'hold':
      return explainHold(input.rec, input.addedWeight, ctx);
  }
}

/** The suggestion in a few words, for the coach question: "185 lb × 6–8". */
export function suggestionLabel(input: WhyInput, unit: string): string | null {
  const added = (n: number) => (n > 0 ? ` with ${trim(n)} ${unit} added` : '');
  switch (input.kind) {
    case 'weighted': {
      const r = input.rec;
      return r.suggestedWeight == null ? null : `${trim(r.suggestedWeight)} ${unit} × ${r.repRange[0]}–${r.repRange[1]}`;
    }
    case 'assisted': {
      const r = input.rec;
      return r.suggestedAssist == null
        ? null
        : `${trim(r.suggestedAssist)} ${unit} of assistance × ${r.repRange[0]}–${r.repRange[1]}`;
    }
    case 'reps':
      return input.rec.suggestedReps == null ? null : `${input.rec.suggestedReps} reps${added(input.addedWeight)}`;
    case 'hold':
      return input.rec.suggestedSeconds == null
        ? null
        : `a ${formatHold(input.rec.suggestedSeconds)} hold${added(input.addedWeight)}`;
  }
}

/**
 * What "Ask the coach" puts in the coach's message box. Only fills the box:
 * the user reads it, can change it, and sends it themselves.
 */
export function coachQuestion(exerciseName: string, suggestion: string): string {
  const name = exerciseName.trim() || 'this exercise';
  return `For my next set of ${name} the app suggests ${suggestion}. Why that, and is it right for me today?`;
}

// --- Weighted and assisted ----------------------------------------------------

function explainLoad(input: Extract<WhyInput, { kind: 'weighted' | 'assisted' }>, ctx: WhyContext): string[] {
  const rec = input.rec;
  if (input.kind === 'weighted' && rec.program && rec.suggestedWeight != null) {
    return explainProgram(rec.program, rec.suggestedWeight, rec.e1rm, ctx);
  }
  const basis = rec.basis;
  if (!basis || rec.suggestedWeight == null || rec.e1rm == null) return [];
  const assisted = input.kind === 'assisted';
  const { unit } = ctx;
  const w = (n: number) => `${trim(n)} ${unit}`;
  const [lo, hi] = rec.repRange;
  const last = basis.last;

  const setText = (s: LoggedSet) => {
    const load = !assisted ? trim(s.weight) : s.assistWeight != null ? `${w(s.assistWeight)} assist` : `${w(s.weight)} moved`;
    return `${load} × ${s.reps}${s.rpe != null ? ` at RPE ${trim(s.rpe)}` : ' (no RPE, read as all-out)'}`;
  };

  const lines: string[] = [];

  // 1. The estimate and where it came from.
  const what = assisted ? `Estimated 1RM ${w(rec.e1rm)} (bodyweight minus assistance)` : `Estimated 1RM ${w(rec.e1rm)}`;
  lines.push(
    basis.sets.length === 1
      ? `${what}, from ${setText(last)} ${onDay(last.performedAt, ctx)}.`
      : `${what}, from your last ${basis.sets.length} sets (${daySpan(basis.sets, ctx)}), the newest counting most. Latest: ${setText(last)}.`,
  );

  // 2. What the load is priced for.
  const capNote = basis.targetReps > MAX_EFFECTIVE_REPS ? `, counted as ${MAX_EFFECTIVE_REPS} as the estimate is` : '';
  lines.push(
    `Set for about ${basis.targetReps} all-out reps (RPE 10)${capNote}, the middle of your ${lo}–${hi} range${ctx.rangeFromPreset ? ' from this preset' : ''}.`,
  );

  // 3. Against the last set, and why.
  // Assisted: assistance against the assistance last time, so a change in
  // bodyweight since isn't read as a change in the suggestion. Less of it is
  // "up", a harder set.
  const assistNow = input.kind === 'assisted' ? input.rec.suggestedAssist : null;
  const assistThen = assisted ? (last.assistWeight ?? null) : null;
  const byAssist = assistNow != null && assistThen != null;
  const now = byAssist ? assistNow : rec.suggestedWeight;
  const then = byAssist ? assistThen : last.weight;
  const diff = Math.abs(now - then);
  const dir = diff < 0.05 ? 'same' : (byAssist ? now < then : now > then) ? 'up' : 'down';
  const head = byAssist
    ? dir === 'same'
      ? `Same assistance as your last set (${w(then)})`
      : `${w(diff)} ${dir === 'up' ? 'less' : 'more'} assistance than your last set (${w(then)})`
    : assisted
      ? dir === 'same'
        ? `Same load moved as your last set (${w(then)})`
        : `${w(diff)} ${dir === 'up' ? 'more' : 'less'} moved than your last set (${w(then)})`
      : dir === 'same'
        ? `Same as your last set (${w(then)})`
        : `${dir === 'up' ? 'Up' : 'Down'} ${w(diff)} from your last set (${w(then)})`;
  const reasons: string[] = [];
  // Which way the reason given moves the load, before rounding to a real step.
  let expected: 'up' | 'down' | 'notDown' | null = null;
  const pct = Math.round(Math.abs(basis.correction) * 100);
  const lastRpe = last.rpe != null ? `RPE ${trim(last.rpe)}` : '';
  switch (basis.limit) {
    case 'overRangeStep':
      expected = 'up';
      reasons.push(`it had ${last.reps} reps, past the top of ${hi}, so this goes at least one step ${assisted ? 'harder' : 'heavier'}`);
      break;
    case 'capRise':
      expected = 'up';
      reasons.push(`your estimate says more, but a change is held to ${Math.round(MAX_STEP_CHANGE * 100)}% at a time`);
      break;
    case 'capDrop':
      expected = 'down';
      reasons.push(`your estimate says less, but a change is held to ${Math.round(MAX_STEP_CHANGE * 100)}% at a time`);
      break;
    case 'hardSet':
      expected = 'down';
      reasons.push(`it was ${lastRpe} and short of ${lo} reps, so this one is lighter than it`);
      break;
    case 'easySet':
      expected = 'notDown';
      reasons.push(`it felt easy at ${lastRpe}, so this won't go lighter`);
      break;
    default:
      if (basis.overRange) {
        expected = 'up';
        reasons.push(
          basis.pricedFromLastSet
            ? `it had ${last.reps} reps, past the top of ${hi}, so it was priced from that set alone`
            : `it had ${last.reps} reps, past the top of ${hi}`,
        );
      } else if (basis.correction > 0) {
        expected = 'notDown';
        reasons.push(`it felt easy at ${lastRpe}, so the estimate is nudged ${pct}% heavier`);
      } else if (basis.correction < 0) {
        expected = 'down';
        reasons.push(`it was ${lastRpe} and short of ${lo} reps, so the estimate is nudged ${pct}% lighter`);
      } else {
        const from = basis.sets.length > 1 ? 'the average of your recent sets puts' : 'your estimate puts';
        reasons.push(
          dir === 'same' ? `${from} you right there` : `${from} you ${dir === 'up' ? 'above' : 'below'} it`,
        );
      }
  }
  // Each reason above moves the unrounded load its own way (the recommender's
  // limits make sure of it), so only rounding to a step can undo it.
  const undone =
    (expected === 'up' && dir !== 'up') ||
    (expected === 'down' && dir !== 'down') ||
    (expected === 'notDown' && dir === 'down');
  // For assisted sets a change in bodyweight can undo it too: the load moved
  // stays, the assistance that gives it doesn't.
  const bodyNow = byAssist ? rec.suggestedWeight + assistNow : null;
  const bodyThen = byAssist ? last.weight + assistThen : null;
  const bodyChanged = bodyNow != null && bodyThen != null && Math.abs(bodyNow - bodyThen) >= 0.05;
  let tail = '';
  if (undone && bodyChanged) tail = `, with your bodyweight now ${w(bodyNow)} (it was ${w(bodyThen)})`;
  else if (undone && !basis.roundedEasier) tail = `, but that rounds to ${w(now)}${byAssist ? ' of assistance' : ''}`;
  let line3 = `${head}: ${reasons.join('; ')}${tail}.`;
  if (basis.roundedEasier) {
    line3 += assisted
      ? ' Rounded to more assistance, as it is your first working set today.'
      : ' Rounded down, as it is your first working set today.';
  }
  lines.push(line3);

  // 4. Sets scaled in from other machines.
  const converted = new Map<string, { ratio: number; count: number }>();
  for (const s of basis.sets) {
    if (!s.convertedFrom) continue;
    const c = converted.get(s.convertedFrom.machineId);
    if (c) c.count += 1;
    else converted.set(s.convertedFrom.machineId, { ratio: s.convertedFrom.ratio, count: 1 });
  }
  if (converted.size > 0) {
    const parts = [...converted.entries()].map(
      ([id, c]) =>
        `${c.count} of these sets ${c.count === 1 ? 'was' : 'were'} on ${ctx.machineLabel?.(id) ?? 'another machine'}, converted ×${trim(c.ratio)}`,
    );
    lines.push(`${parts.join('; ')} from sessions you did on both.`);
  }

  return lines;
}

// --- Program sessions ----------------------------------------------------------

/**
 * A weight a program set (recommendWithProgram): what the program asks for
 * today, what last moved it, and anything today's sets changed.
 */
function explainProgram(program: ProgramBasis, suggested: number, e1rm: number | null, ctx: WhyContext): string[] {
  const t = program.target;
  const w = (n: number) => `${trim(n)} ${ctx.unit}`;
  const reps = t.repLow === t.repHigh ? `${t.repLow}` : `${t.repLow}–${t.repHigh}`;
  const wave =
    t.trainingMax != null && t.pct != null
      ? `, ${trim(Math.round(t.pct * 1000) / 10)}% of your ${w(t.trainingMax)} training max`
      : '';
  const lines = [`Your program set this: ${t.sets}×${reps} at ${w(t.weight)}${wave} (${t.programName}, ${t.heading}).`];

  const moved = w(Math.abs(t.change));
  switch (t.reason) {
    case 'startHistory':
      lines.push(
        t.trainingMax != null
          ? 'Your training max started at 90% of your estimated 1RM from your recent sets of this lift.'
          : 'It’s your starting weight, worked out from your recent sets of this lift with room to build.',
      );
      break;
    case 'startDefault':
      lines.push('It’s a light starting weight, as you have no recent sets of this lift. It goes up as you get the reps.');
      break;
    case 'startEdited':
      lines.push(t.trainingMax != null ? 'It’s the training max you chose at the start.' : 'It’s the starting weight you chose.');
      break;
    case 'up':
      lines.push(`Up ${moved} from last time, as every set reached the top of the reps.`);
      break;
    case 'upEasy':
      lines.push(`Up ${moved}, two steps, as you got every rep last time and every set felt easy.`);
      break;
    case 'held':
      lines.push('Same as last time: every set was in the rep range, and it goes up once they all reach the top.');
      break;
    case 'missed':
      lines.push('Same as last time, which was short of the reps. Miss it again a time or two and it drops 10% to build back up.');
      break;
    case 'deload':
      lines.push(`Down ${moved} (10%) after missing the reps a few sessions in a row, to build back up.`);
      break;
    case 'cycleUp':
      lines.push(`Your training max went up ${moved} this cycle, after you got every rep in the heaviest week.`);
      break;
    case 'cycleHeld':
      lines.push('Your training max stayed the same this cycle, as the heaviest week wasn’t done in full.');
      break;
    case 'cycleDeload':
      lines.push(`Your training max went down ${moved} (10%) after two cycles short in the heaviest week.`);
      break;
  }

  if (program.easedOff) {
    lines.push(`Your last set today was short of ${t.repLow} reps at that weight, so this one is ${w(suggested)}, from how today’s sets went.`);
  } else if (Math.abs(suggested - t.weight) >= 0.05) {
    lines.push(`Rounded to ${w(suggested)} for the equipment in use.`);
  }
  if (e1rm != null) lines.push(`For reference, your estimated 1RM is ${w(e1rm)}.`);
  return lines;
}

// --- Bodyweight reps ------------------------------------------------------------

function explainReps(rec: RepsRecommendation, addedWeight: number, ctx: WhyContext): string[] {
  const basis = rec.basis;
  if (!basis || rec.suggestedReps == null || rec.estimatedMaxReps == null) return [];
  const last = basis.last;
  const at = addedWeight > 0 ? ` with ${trim(addedWeight)} ${ctx.unit} added` : '';
  const setText = (s: { reps: number; rpe: number | null }) =>
    `${s.reps} reps${s.rpe != null ? ` at RPE ${trim(s.rpe)}` : ' (no RPE, read as all-out)'}`;

  const lines: string[] = [];
  lines.push(
    basis.sets.length === 1
      ? `Estimated max ${trim(rec.estimatedMaxReps)} reps${at}, from ${setText(last)} ${onDay(last.performedAt, ctx)}.`
      : `Estimated max ${trim(rec.estimatedMaxReps)} reps${at}, from your last ${basis.sets.length} sets (${daySpan(basis.sets, ctx)}), the newest counting most. Latest: ${setText(last)}.`,
  );
  lines.push('Each set counts its reps plus the reps its RPE says you had left. The suggestion is a set to failure.');

  const diff = rec.suggestedReps - last.reps;
  const head =
    diff === 0 ? 'Same reps as your last set' : `${diff > 0 ? 'Up' : 'Down'} ${Math.abs(diff)} from your last set`;
  // An RPE is given as the reason only when it agrees with the change: older
  // sets in the average can pull the other way.
  let reason: string;
  if (basis.capped) reason = `held to ${MAX_REP_JUMP} more than it at a time`;
  else if (last.rpe != null && last.rpe < 8 && diff > 0) reason = `it felt easy at RPE ${trim(last.rpe)}`;
  else if (last.rpe != null && last.rpe >= 9.5 && diff <= 0) reason = `it was close to failure at RPE ${trim(last.rpe)}`;
  else if (basis.sets.length > 1) reason = "that's where the average of your recent sets lands";
  else if (last.rpe == null) reason = 'it had no RPE, so it was read as all-out';
  else reason = `that's its reps plus the ${trim(repsInReserve(last.rpe))} its RPE says you had left`;
  lines.push(`${head}: ${reason}.`);
  return lines;
}

// --- Timed holds ----------------------------------------------------------------

function explainHold(rec: DurationRecommendation, addedWeight: number, ctx: WhyContext): string[] {
  const basis = rec.basis;
  if (!basis || rec.suggestedSeconds == null || rec.estimatedMaxSeconds == null) return [];
  const last = basis.last;
  const at = addedWeight > 0 ? ` with ${trim(addedWeight)} ${ctx.unit} added` : '';
  const holdText = (s: { seconds: number; rpe: number | null }) =>
    `${formatHold(s.seconds)}${s.rpe != null ? ` at RPE ${trim(s.rpe)}` : ' (no RPE, read as all-out)'}`;

  const lines: string[] = [];
  lines.push(
    basis.sets.length === 1
      ? `Estimated longest hold ${formatHold(rec.estimatedMaxSeconds)}${at}, from ${holdText(last)} ${onDay(last.performedAt, ctx)}.`
      : `Estimated longest hold ${formatHold(rec.estimatedMaxSeconds)}${at}, from your last ${basis.sets.length} holds (${daySpan(basis.sets, ctx)}), the newest counting most. Latest: ${holdText(last)}.`,
  );
  lines.push(
    `Each rep your RPE says you had left counts as ${Math.round(HOLD_RESERVE_FRACTION * 100)}% more time. Rounded to ${HOLD_STEP_SECONDS} seconds.`,
  );

  const diff = rec.suggestedSeconds - last.seconds;
  const head =
    diff === 0
      ? 'Same as your last hold'
      : `${diff > 0 ? 'Up' : 'Down'} ${formatHold(Math.abs(diff))} from your last hold`;
  let reason: string;
  if (basis.capped) reason = 'held to the most one suggestion can add';
  else if (last.rpe != null && last.rpe < 8 && diff > 0) reason = `it felt easy at RPE ${trim(last.rpe)}`;
  else if (last.rpe != null && last.rpe >= 9.5 && diff <= 0) reason = `it was close to your limit at RPE ${trim(last.rpe)}`;
  else if (basis.sets.length > 1) reason = "that's where the average of your recent holds lands";
  else if (last.rpe == null) reason = 'it had no RPE, so it was read as all-out';
  else reason = 'that hold plus the time its RPE says you had left lands there';
  lines.push(`${head}: ${reason}.`);
  return lines;
}

// --- Helpers ----------------------------------------------------------------------

function onDay(when: string | number | Date, ctx: WhyContext): string {
  const day = ctx.formatDay(when);
  return day === 'today' || day === 'yesterday' ? day : `on ${day}`;
}

/** "Dec 3 to Dec 12", or "all today" when the sets share a day. */
function daySpan(sets: readonly { performedAt: string | number | Date }[], ctx: WhyContext): string {
  const first = ctx.formatDay(sets[0].performedAt);
  const last = ctx.formatDay(sets[sets.length - 1].performedAt);
  return first === last ? `all ${first}` : `${first} to ${last}`;
}

/** 152.5 -> "152.5", 150 -> "150". */
function trim(n: number): string {
  return Number(n.toFixed(1)).toString();
}

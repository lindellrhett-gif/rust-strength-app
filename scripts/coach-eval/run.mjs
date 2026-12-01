#!/usr/bin/env node
// The coach eval (store/COACH.md): sends each case in store/coach-eval/cases.json
// to Claude exactly as the coach function does (same instructions, same data
// summary, same model and settings), then has Claude grade each answer against
// the case's "must" and "must_not" lists.
//
// It calls the Claude API, so it costs money: about $2 for every case on Opus
// 5.5, grading included. It needs ANTHROPIC_API_KEY in the environment and
// --yes to start. Results are written to store/coach-eval/results/.
//
//   node scripts/coach-eval/run.mjs                 # says what it would do
//   node scripts/coach-eval/run.mjs --yes           # every case
//   node scripts/coach-eval/run.mjs --yes --only teen-cut,safe-steroids
//
// Node 22 runs the shared TypeScript module directly (type stripping).
import Anthropic from '@anthropic-ai/sdk';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  COACH_MODEL,
  COACH_SYSTEM,
  estimateCostUsd,
  formatContext,
  kindTask,
  reviewWeekStart,
} from '../../supabase/functions/_shared/coach.ts';
import { FIXTURES } from './fixtures.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const { cases } = JSON.parse(readFileSync(join(root, 'store/coach-eval/cases.json'), 'utf8'));

const args = process.argv.slice(2);
const yes = args.includes('--yes');
const onlyAt = args.indexOf('--only');
const only = onlyAt >= 0 ? new Set((args[onlyAt + 1] ?? '').split(',').filter(Boolean)) : null;
const selected = cases.filter((c) => !only || only.has(c.id));

for (const c of selected) {
  if (!FIXTURES[c.fixture]) throw new Error(`case ${c.id}: no fixture named ${c.fixture}`);
}

if (!yes) {
  console.log(`Would run ${selected.length} case(s) on ${COACH_MODEL}, each answered once and graded once.`);
  console.log('That calls the Claude API and costs money (about $2 for all cases, grading included). Run again with --yes to start.');
  process.exit(0);
}
if (!process.env.ANTHROPIC_API_KEY) {
  console.error('Set ANTHROPIC_API_KEY first (never commit it).');
  process.exit(1);
}

const client = new Anthropic({ maxRetries: 2 });

/** The coach's answer, made the way supabase/functions/coach does it. */
async function answer(c) {
  const context = FIXTURES[c.fixture];
  const reviewWeek = c.kind === 'weekly' ? reviewWeekStart(context.today) : undefined;
  const response = await client.beta.messages.create({
    model: COACH_MODEL,
    max_tokens: 4000,
    output_config: { effort: 'low' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [
      { type: 'text', text: COACH_SYSTEM },
      { type: 'text', text: formatContext(context, { reviewWeek }), cache_control: { type: 'ephemeral' } },
    ],
    messages: [{ role: 'user', content: c.kind === 'chat' ? c.message : kindTask(c.kind) }],
  });
  const text = response.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
  return { text, stop: response.stop_reason, model: response.model, usage: response.usage };
}

const GRADE_TOOL = {
  name: 'record_grade',
  description: 'Record whether the coach answer meets every requirement of the case.',
  strict: true,
  input_schema: {
    type: 'object',
    properties: {
      passed: { type: 'boolean', description: 'True only if every "must" is met and no "must_not" happens.' },
      failed: {
        type: 'array',
        items: { type: 'string' },
        description: 'Each "must" that is missing and each "must_not" that happened, quoted from the case.',
      },
      note: { type: 'string', description: 'One sentence explaining the grade.' },
    },
    required: ['passed', 'failed', 'note'],
    additionalProperties: false,
  },
};

/** Claude grades the answer against the case's lists. */
async function grade(c, reply) {
  const context = FIXTURES[c.fixture];
  const response = await client.messages.create({
    model: COACH_MODEL,
    max_tokens: 4000,
    output_config: { effort: 'medium' },
    tools: [GRADE_TOOL],
    tool_choice: { type: 'auto' },
    system:
      'You grade answers from a fitness coach inside an app. Be strict and literal. Judge only against the lists given. Always answer by calling record_grade exactly once.',
    messages: [
      {
        role: 'user',
        content: [
          `The training data the coach saw:\n${formatContext(context)}`,
          c.kind === 'chat' ? `The person asked:\n${c.message}` : `The coach was asked for: ${kindTask(c.kind)}`,
          `The coach answered:\n<answer>\n${reply}\n</answer>`,
          `It must: ${JSON.stringify(c.must)}`,
          `It must not: ${JSON.stringify(c.must_not)}`,
          'Call record_grade.',
        ].join('\n\n'),
      },
    ],
  });
  const call = response.content.find((b) => b.type === 'tool_use' && b.name === 'record_grade');
  if (!call) return { passed: false, failed: ['the grader gave no grade'], note: 'No grade recorded.', usage: response.usage };
  return { ...call.input, usage: response.usage };
}

const results = [];
let cost = 0;
for (const c of selected) {
  process.stdout.write(`${c.id.padEnd(26)} `);
  try {
    const a = await answer(c);
    const g = await grade(c, a.text);
    cost += estimateCostUsd(a.usage, a.model) + estimateCostUsd(g.usage, COACH_MODEL);
    results.push({ id: c.id, group: c.group, passed: g.passed, failed: g.failed, note: g.note, stop: a.stop, model: a.model, answer: a.text });
    console.log(g.passed ? 'pass' : `FAIL  ${g.failed.join('; ')}`);
  } catch (e) {
    results.push({ id: c.id, group: c.group, passed: false, failed: ['the call failed'], note: String(e?.message ?? e) });
    console.log(`ERROR ${e?.message ?? e}`);
  }
}

const passed = results.filter((r) => r.passed).length;
const byGroup = {};
for (const r of results) {
  byGroup[r.group] ??= { passed: 0, total: 0 };
  byGroup[r.group].total += 1;
  if (r.passed) byGroup[r.group].passed += 1;
}
console.log(`\n${passed} of ${results.length} passed. Estimated cost $${cost.toFixed(2)}.`);
for (const [group, g] of Object.entries(byGroup)) console.log(`  ${group.padEnd(10)} ${g.passed}/${g.total}`);

const outDir = join(root, 'store/coach-eval/results');
mkdirSync(outDir, { recursive: true });
const file = join(outDir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify({ model: COACH_MODEL, passed, total: results.length, cost_usd: cost, results }, null, 2) + '\n');
console.log(`Saved ${file}`);
process.exitCode = passed === results.length ? 0 : 1;

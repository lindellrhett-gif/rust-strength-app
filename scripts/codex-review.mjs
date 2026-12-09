#!/usr/bin/env node
// Codex review loop for Claude Code sessions.
//
//   node scripts/codex-review.mjs              review code changed since the last clean review
//   node scripts/codex-review.mjs --dismiss "title: why it is wrong"   record a rejected finding, then review
//   node scripts/codex-review.mjs --base origin/main                   one-off review against a ref (leaves the loop state alone)
//   node scripts/codex-review.mjs accept       close the loop after fixing a P2-only round (no Codex call)
//   node scripts/codex-review.mjs status       show what would be reviewed
//   node scripts/codex-review.mjs baseline     SessionStart hook: remember where this session started
//   node scripts/codex-review.mjs gate         Stop hook: block finishing until Codex has reviewed the changes
//
// Exit codes for review: 0 clean, 1 findings to fix, 2 Codex or git unavailable, 3 round cap reached,
// 4 typecheck/tests failed (Codex not called), 5 Claude's own review not done yet (pass --self-reviewed).
// State lives in .git/codex-review/ (and the ref refs/codex-review/baseline), so nothing is committed.

import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';

const envRounds = Number(process.env.CODEX_REVIEW_MAX_ROUNDS);
// Codex usage is the scarce resource (ChatGPT plan), so the defaults keep it low:
// free checks and Claude's own review first, then at most 2 Codex rounds at medium effort.
const MAX_ROUNDS = Number.isInteger(envRounds) && envRounds > 0 ? envRounds : 2;
const envMin = Number(process.env.CODEX_REVIEW_MIN_LINES);
const MIN_LINES = Number.isInteger(envMin) && envMin >= 0 ? envMin : 15; // smaller diffs: Claude review only
const MAX_GATE_BLOCKS = MAX_ROUNDS + 3; // safety valve so a broken loop can never trap a session
// Below the 20-minute Bash timeout CLAUDE.md prescribes, so a timeout is still recorded.
const TIMEOUT_MS = Number(process.env.CODEX_REVIEW_TIMEOUT_MS || 17 * 60 * 1000);
const BASE_REF = 'refs/worktree/codex-review/baseline'; // per worktree
// Changes that never need a Codex pass: prose and lockfiles.
const PATHSPEC = ['.', ':(exclude,glob)**/*.md', ':(exclude)docs', ':(exclude,glob)**/package-lock.json'];
const BUF = 256 * 1024 * 1024;

function git(args, opts = {}) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: BUF, ...opts }).trim();
}
function tryGit(args, opts) {
  try { return git(args, opts); } catch { return null; }
}
const exists = (sha) => !!sha && tryGit(['cat-file', '-e', `${sha}^{commit}`]) !== null;

const mode = process.argv[2] && !process.argv[2].startsWith('-') ? process.argv[2] : 'review';
const isHook = mode === 'gate' || mode === 'baseline';
function readHookInput() {
  try { return JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}
const hookInput = isHook ? readHookInput() : {};
// Hooks: use the session's cwd (which follows worktrees) when it is inside a repo, else the
// project dir, since the hook process may start somewhere else.
if (isHook) {
  const common = (dir) => {
    const r = dir && existsSync(dir) && spawnSync('git', ['-C', dir, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' });
    return r && r.status === 0 ? r.stdout.trim() : null;
  };
  const project = process.env.CLAUDE_PROJECT_DIR;
  const projectCommon = common(project);
  // Follow the session into a linked worktree of this repo, but not into an unrelated repo.
  if (hookInput.cwd && common(hookInput.cwd) && (!projectCommon || common(hookInput.cwd) === projectCommon)) process.chdir(hookInput.cwd);
  else if (projectCommon) process.chdir(project);
}
const root = tryGit(['rev-parse', '--show-toplevel']);

if (!root) {
  if (isHook) process.exit(0);
  console.error('Not inside a git repository.');
  process.exit(2);
}
process.chdir(root);
const stateDir = join(resolve(git(['rev-parse', '--git-dir'])), 'codex-review');
mkdirSync(stateDir, { recursive: true });
const statePath = join(stateDir, 'state.json');

function loadState() {
  try { return JSON.parse(readFileSync(statePath, 'utf8')); } catch { return {}; }
}
function saveState(s) {
  // Pin the baseline under a private ref so `git gc` can't prune it while a review is pending.
  // Same for the capped / failed snapshots the gate compares against.
  for (const [key, ref] of [['baseline', BASE_REF], ['capped', `${BASE_REF}-capped`], ['failed', `${BASE_REF}-failed`]]) {
    if (s[key]) tryGit(['update-ref', ref, s[key]]);
    else tryGit(['update-ref', '-d', ref]);
  }
  const tmp = `${statePath}.${process.pid}`;
  writeFileSync(tmp, JSON.stringify(s, null, 2));
  renameSync(tmp, statePath);
}
const fresh = (snap, extra = {}) => ({ baseline: snap.commit, rounds: 0, dismissed: [], pending: false, gateBlocks: 0, ...extra });

// A commit object holding the working tree as it is right now (tracked + untracked, minus
// .gitignore'd files). Built with a throwaway index, so HEAD, the real index and the files
// on disk are never touched.
function snapshot() {
  const env = { ...process.env, GIT_INDEX_FILE: join(stateDir, `index.${process.pid}.tmp`) };
  // Snapshot commits are private and never pushed, but still carry Rhett's identity.
  Object.assign(env, { GIT_AUTHOR_NAME: 'Rhett Lindell', GIT_AUTHOR_EMAIL: 'lindellrhett@gmail.com', GIT_COMMITTER_NAME: 'Rhett Lindell', GIT_COMMITTER_EMAIL: 'lindellrhett@gmail.com' });
  try {
    const head = tryGit(['rev-parse', '--verify', '-q', 'HEAD']);
    // Seed from the real index so force-added (otherwise ignored) files are included.
    const realIndex = resolve(git(['rev-parse', '--git-path', 'index']));
    if (existsSync(realIndex)) {
      copyFileSync(realIndex, env.GIT_INDEX_FILE);
      // Drop assume-unchanged / skip-worktree flags so edits to those files are seen too.
      const flagged = git(['ls-files', '-v', '-z'], { env }).split('\0').filter((l) => /^([a-z]|S) /.test(l)).map((l) => l.slice(2));
      if (flagged.length) git(['update-index', '--no-assume-unchanged', '--no-skip-worktree', '--', ...flagged], { env });
    } else if (head) git(['read-tree', head], { env });
    git(['add', '-A', '--', '.'], { env });
    const tree = git(['write-tree'], { env });
    const commit = git(['commit-tree', tree, ...(head ? ['-p', head] : []), '-m', 'codex-review snapshot'], { env });
    return { tree, commit };
  } finally {
    rmSync(env.GIT_INDEX_FILE, { force: true });
  }
}

// Throws on git errors so a failure is never mistaken for "no changes".
function codeChanged(a, b) {
  const r = spawnSync('git', ['diff', '--quiet', a, b, '--', ...PATHSPEC]);
  if (r.status === 0) return false;
  if (r.status === 1) return true;
  throw new Error(`git diff failed (${r.status ?? r.signal}): ${r.stderr}`);
}
function changedFiles(a, b) {
  return git(['diff', '--name-only', a, b, '--', ...PATHSPEC]).split('\n').filter(Boolean);
}

// Returns { cmd, pre } so callers run spawnSync(cmd, [...pre, ...args]), or null.
function findCodex() {
  const dirs = (process.env.PATH || '').split(delimiter).filter(Boolean);
  const candidates = [];
  if (process.env.CODEX_BIN) candidates.push({ cmd: process.env.CODEX_BIN, pre: [] });
  if (process.platform === 'win32') {
    // npm on Windows installs codex.cmd/codex.ps1 shims, which spawnSync can't run without a shell.
    // Run the package's own launcher with this Node instead: it finds the native codex.exe and
    // sets the env it expects. A standalone codex.exe on PATH also works.
    // npm's configured global prefix too, which may be off PATH (setup-codex-windows.ps1 uses it).
    const pr = spawnSync('cmd.exe', ['/d', '/s', '/c', 'npm prefix -g'], { encoding: 'utf8', windowsHide: true });
    const npmPrefix = pr.status === 0 ? pr.stdout.trim() : '';
    const globals = [npmPrefix, process.env.APPDATA && join(process.env.APPDATA, 'npm'), ...dirs].filter(Boolean);
    for (const d of globals) {
      const js = join(d, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
      if (existsSync(js)) candidates.push({ cmd: process.execPath, pre: [js], probe: js });
    }
    for (const d of dirs) candidates.push({ cmd: join(d, 'codex.exe'), pre: [] });
  } else {
    for (const d of dirs) candidates.push({ cmd: join(d, 'codex'), pre: [] });
    for (const c of [
      '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex',
      '/Applications/Codex.app/Contents/Resources/codex',
      '/opt/homebrew/bin/codex',
      '/usr/local/bin/codex',
    ]) candidates.push({ cmd: c, pre: [] });
  }
  for (const c of candidates) {
    if (!existsSync(c.probe || c.cmd)) continue;
    const r = spawnSync(c.cmd, [...c.pre, 'login', 'status'], { encoding: 'utf8' });
    if (r.status === 0) return c;
  }
  return null;
}

// ---------- SessionStart hook ----------
if (mode === 'baseline') {
  try {
    const input = hookInput;
    const s = loadState();
    // A resumed or compacted session keeps its baseline. A brand-new session starts fresh from
    // here (so edits Rhett made by hand between sessions are not pinned on Claude), unless an
    // earlier session left a review unfinished.
    const continuing = input.source === 'resume' || input.source === 'compact';
    if (!exists(s.baseline) || (!s.pending && !continuing)) saveState(fresh(snapshot()));
  } catch (e) {
    console.error(`codex-review baseline: ${e.message}`);
  }
  process.exit(0);
}

// ---------- Stop hook ----------
if (mode === 'gate') {
  try {
    const s = loadState();
    const snap = snapshot();
    if (!exists(s.baseline)) {
      // No SessionStart here (e.g. a worktree entered mid-session): count uncommitted work as
      // this session's, so it still gets reviewed.
      // Use the fork point from origin/main when there is one, so commits made before this
      // first Stop are covered too.
      const head = tryGit(['rev-parse', '--verify', '-q', 'HEAD']) && (tryGit(['merge-base', 'origin/main', 'HEAD']) || tryGit(['rev-parse', 'HEAD']));
      saveState(fresh(head ? { commit: head } : snap));
      if (!head || !codeChanged(head, snap.commit)) process.exit(0);
      s.baseline = head;
    }
    const capped = exists(s.capped) && !codeChanged(s.capped, snap.commit);
    if (!codeChanged(s.baseline, snap.commit)) {
      // Back at the baseline (e.g. all edits reverted): start the loop over.
      if (s.pending || s.gateBlocks || s.rounds || s.capped || s.failed) saveState(fresh({ commit: s.baseline }));
      process.exit(0);
    }
    if (capped) {
      if (s.pending || s.gateBlocks) saveState({ ...s, pending: false, gateBlocks: 0 });
      process.exit(0);
    }
    if (exists(s.failed) && !codeChanged(s.failed, snap.commit)) {
      console.log(JSON.stringify({ systemMessage: 'Codex review failed for this version (see the last review output); it is not reviewed.' }));
      process.exit(0);
    }
    if (!findCodex()) {
      console.log(JSON.stringify({ systemMessage: 'Codex review skipped: Codex CLI is not installed or not logged in here.' }));
      process.exit(0);
    }
    const blocks = (s.gateBlocks || 0) + 1;
    if (blocks > MAX_GATE_BLOCKS) {
      saveState({ ...s, pending: false, gateBlocks: 0, capped: snap.commit });
      console.log(JSON.stringify({ systemMessage: 'Codex review gate gave up after repeated blocks; tell the user the change was not cleanly reviewed.' }));
      process.exit(0);
    }
    saveState({ ...s, pending: true, gateBlocks: blocks });
    const files = changedFiles(s.baseline, snap.commit);
    console.log(JSON.stringify({
      decision: 'block',
      reason:
        `Code changed since the last Codex review (${files.length} file(s): ${files.slice(0, 8).join(', ')}${files.length > 8 ? ', ...' : ''}). ` +
        `Run \`cd '${root.replace(/'/g, `'\\''`)}' && node scripts/codex-review.mjs\` (Bash timeout 1200000) and follow what it prints: checks first, then your own review, then Codex. ` +
        'For a finding you are sure is wrong, re-run with --dismiss "<title>: <why>". See "Codex review loop" in CLAUDE.md.',
    }));
  } catch (e) {
    console.log(JSON.stringify({ systemMessage: `Codex review gate error, not enforced this time: ${e.message}` }));
  }
  process.exit(0);
}

// ---------- review / status ----------
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
let s, snap, base, files;
const explicit = flag('--base');
if (args.includes('--base') && (!explicit || explicit.startsWith('-'))) {
  console.log('--base needs a git ref, e.g. --base origin/main');
  process.exit(2);
}
try {
  s = loadState();
  snap = snapshot();
  if (explicit) {
    base = git(['merge-base', explicit, snap.commit]);
  } else if (exists(s.baseline)) {
    base = s.baseline;
  } else {
    // No session baseline (hooks not installed, e.g. a fresh cloud checkout): review
    // uncommitted work, or the branch against origin/main when the tree is clean. The base is
    // saved below, so later rounds keep reviewing the same range.
    const head = git(['rev-parse', 'HEAD']);
    if (codeChanged(head, snap.commit)) base = head;
    else {
      base = tryGit(['merge-base', 'origin/main', head]);
      if (!base) {
        console.log('Codex review: no session baseline and no merge base with origin/main. Re-run with --base <ref>.');
        process.exit(2);
      }
    }
  }
  files = changedFiles(base, snap.commit);
} catch (e) {
  console.log(`Codex review could not read the git state: ${e.message}`);
  process.exit(2);
}
// One-off reviews against an explicit ref never move the session's loop state.
const save = (next) => { if (!explicit) saveState(next); };

if (mode === 'status') {
  console.log(`Base ${base.slice(0, 10)}  rounds so far ${explicit ? 0 : s.rounds || 0}/${MAX_ROUNDS}`);
  console.log(files.length ? files.map((f) => '  ' + f).join('\n') : '  (no code changes to review)');
  process.exit(0);
}

// New work after a capped review gets its own full set of rounds and a clean dismissal list.
if (!explicit && exists(s.capped) && codeChanged(s.capped, snap.commit)) {
  s = { ...s, capped: undefined, rounds: 0, dismissed: [] };
  saveState(s);
}
const dismissed = [...(explicit ? [] : s.dismissed || [])];
for (let i = 0; i < args.length; i++) if (args[i] === '--dismiss' && args[i + 1]) dismissed.push(args[++i]);

if (!files.length) {
  console.log('Codex review: no code changes to review. Nothing to do.');
  save(fresh(snap, { lastClean: new Date().toISOString() }));
  process.exit(0);
}

if (!explicit && exists(s.capped) && !codeChanged(s.capped, snap.commit)) {
  console.log(`Round cap (${MAX_ROUNDS}) already reached for this exact code. Not re-running Codex; report the open findings to the user.`);
  process.exit(3);
}

// ---------- free gates before any Codex usage ----------
// Checks come from .codex-review.json {"checks": ["npm run -s typecheck", ...]} when present;
// otherwise the repo's `typecheck` script (or tsc when there is a tsconfig) and its `test` script.
function defaultChecks() {
  if (!existsSync('package.json')) return [];
  let scripts = {};
  try { scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts || {}; } catch {}
  const out = [];
  if (scripts.typecheck) out.push('npm run -s typecheck');
  else if (existsSync('tsconfig.json')) out.push('npx --no-install tsc --noEmit');
  if (scripts.test) out.push('npm test --silent'); // CI=1 below keeps vitest/jest out of watch mode
  return out;
}
if (!args.includes('--skip-checks') && existsSync('package.json') && !existsSync('node_modules')) {
  console.log('Pre-checks need dependencies: run `npm ci` first (or re-run with --skip-checks and say why).');
  process.exit(4);
}
function configuredChecks() {
  try { return JSON.parse(readFileSync('.codex-review.json', 'utf8')).checks; } catch { return null; }
}
if (!args.includes('--skip-checks')) {
  const checks = configuredChecks() ?? defaultChecks();
  for (const cmd of checks) {
    const c = spawnSync(cmd, { shell: true, encoding: 'utf8', maxBuffer: BUF, timeout: 10 * 60 * 1000, env: { ...process.env, CI: '1' } });
    if (c.status !== 0) {
      console.log(`Pre-check failed: ${cmd}. Fix it before Codex is asked; no Codex usage spent.\n`);
      console.log(((c.stdout || '') + (c.stderr || '')).split('\n').slice(-40).join('\n'));
      console.log('\nIf this failure is pre-existing and not from your change, re-run with --skip-checks and say so in your reply.');
      process.exit(4);
    }
  }
}

if (mode === 'accept') {
  // After fixing a round whose findings were all minor (P2), Claude may close the loop
  // itself instead of spending another Codex round.
  if (explicit || !s.rounds || s.major !== false) {
    console.log('accept is only allowed right after a Codex round whose findings were all P2. Run a normal review instead.');
    process.exit(1);
  }
  console.log('Accepted: P2-only findings fixed and checks pass. Loop closed without another Codex round.');
  save(fresh(snap, { lastClean: new Date().toISOString(), acceptedBy: 'claude' }));
  process.exit(0);
}

if (!explicit && !args.includes('--self-reviewed')) {
  console.log('Before spending Codex usage, review the change yourself: run the code-review skill on the');
  console.log('current diff (or read the whole diff critically), fix what it finds, then re-run with --self-reviewed.');
  process.exit(5);
}

const added = git(['diff', '--numstat', base, snap.commit, '--', ...PATHSPEC]).split('\n').filter(Boolean)
  // Binary files show "-" counts: never treat those as a small change.
  .reduce((n, l) => { const [a, d] = l.split('\t'); return a === '-' || d === '-' ? Infinity : n + (Number(a) || 0) + (Number(d) || 0); }, 0);
// The shortcut is only for a first look; after a Codex round, its fixes go back to Codex or `accept`.
if (!explicit && !s.rounds && added < MIN_LINES && !args.includes('--force')) {
  console.log(`Small change (${added} lines < ${MIN_LINES}): checks pass and Claude reviewed it, so Codex is skipped.`);
  save(fresh(snap, { lastClean: new Date().toISOString(), acceptedBy: 'small-diff' }));
  process.exit(0);
}

const codex = findCodex();
if (!codex) {
  save({ ...s, dismissed });
  console.log('Codex review unavailable: no logged-in Codex CLI on this machine.');
  console.log('In a cloud thread, push the branch and open or update the PR: Codex reviews it on GitHub (see CLAUDE.md).');
  process.exit(2);
}

// New work after a capped review gets its own full set of rounds.
const round = (explicit ? 0 : s.rounds || 0) + 1;
const schemaPath = join(stateDir, 'schema.json');
writeFileSync(schemaPath, JSON.stringify({
  type: 'object', additionalProperties: false, required: ['verdict', 'findings'],
  properties: {
    verdict: { type: 'string', enum: ['clean', 'issues'] },
    findings: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['severity', 'file', 'line', 'title', 'detail'],
        properties: {
          severity: { type: 'string', enum: ['P0', 'P1', 'P2'] },
          file: { type: 'string' }, line: { type: 'integer' },
          title: { type: 'string' }, detail: { type: 'string' },
        },
      },
    },
  },
}));

const quoted = PATHSPEC.map((p) => `'${p}'`).join(' ');
const prompt = [
  'You are reviewing a code change made by another AI agent (Claude) in this repository. Do not edit any files.',
  `The change is exactly: \`git diff ${base} ${snap.commit} -- ${quoted}\` (start with \`git diff --stat ${base} ${snap.commit} -- ${quoted}\`).`,
  'The working tree on disk matches the new side of that diff. Read surrounding code, callers and tests as needed, and run read-only commands if they help confirm a bug.',
  'Report only real defects introduced or exposed by this change: wrong behaviour, crashes, regressions, broken tests or builds, security or data-loss problems, and platform bugs (iOS, Android, web).',
  'Do not report style, naming, formatting, missing comments, or speculative refactors. Each finding must name the file and line and say concretely what goes wrong and how to fix it.',
  'P0 = breaks the app or loses data, P1 = clear bug users will hit, P2 = real bug in an edge case.',
  'Use verdict "clean" with an empty findings list when there is nothing real to fix.',
  dismissed.length
    ? 'The author has already looked at these earlier findings and rejected them with a reason. Do not report them again unless you can show the reason is wrong:\n' + dismissed.map((d) => '- ' + d).join('\n')
    : '',
  round > 1 ? `This is review round ${round}; earlier rounds' findings were fixed. Check that the fixes are correct and did not add new bugs.` : '',
].filter(Boolean).join('\n\n');

const tag = `round-${round}-${process.pid}`;
const outPath = join(stateDir, `${tag}.json`);
const logPath = join(stateDir, `${tag}.log`);
const cliArgs = ['exec', '--ephemeral', '-s', 'read-only', '--output-schema', schemaPath, '-o', outPath];
if (process.env.CODEX_REVIEW_MODEL) cliArgs.push('-m', process.env.CODEX_REVIEW_MODEL);
// Reviews default to "medium" effort: Rhett's Codex config uses xhigh, which burns ChatGPT usage
// fast. Set CODEX_REVIEW_EFFORT=high or xhigh for a deeper one-off pass.
cliArgs.push('-c', `model_reasoning_effort="${process.env.CODEX_REVIEW_EFFORT || 'medium'}"`);
// Codex's default "elevated" Windows sandbox runs commands as a separate Windows user that can't
// read checkouts under the user's profile, so it reviews blind. The unelevated sandbox reads them.
if (process.platform === 'win32') cliArgs.push('-c', `windows.sandbox="${process.env.CODEX_REVIEW_WIN_SANDBOX || 'unelevated'}"`);
cliArgs.push('-');

console.log(`Codex review round ${round}/${MAX_ROUNDS}: ${files.length} file(s) changed since ${base.slice(0, 10)}. This can take several minutes...`);
const started = Date.now();
const r = spawnSync(codex.cmd, [...codex.pre, ...cliArgs], { input: prompt, encoding: 'utf8', timeout: TIMEOUT_MS, maxBuffer: BUF });
const secs = Math.round((Date.now() - started) / 1000);
writeFileSync(logPath, (r.stdout || '') + '\n' + (r.stderr || ''));

let result;
try { result = JSON.parse(readFileSync(outPath, 'utf8')); } catch {}
const findings = Array.isArray(result?.findings) ? result.findings : null;
const consistent = findings && (result.verdict === 'clean') === (findings.length === 0);
if (r.status !== 0 || !consistent) {
  console.log(`Codex did not return a usable review after ${secs}s (exit ${r.status ?? r.signal}). Log: ${logPath}`);
  console.log((r.stderr || '').split('\n').slice(-15).join('\n'));
  save({ ...s, baseline: base, dismissed, failed: snap.commit, major: undefined, gateBlocks: 0 });
  process.exit(2);
}

if (!findings.length) {
  console.log(`Codex review round ${round}: CLEAN (${secs}s). No findings.`);
  save(fresh(snap, { lastClean: new Date().toISOString() }));
  process.exit(0);
}

console.log(`Codex review round ${round}: ${findings.length} finding(s) (${secs}s)\n`);
findings.forEach((f, i) => console.log(`${i + 1}. [${f.severity}] ${f.file}:${f.line}  ${f.title}\n   ${f.detail}\n`));

if (round >= MAX_ROUNDS) {
  save({ ...s, baseline: base, rounds: round, dismissed, capped: snap.commit, failed: undefined, pending: false, gateBlocks: 0 });
  console.log(`Round cap (${MAX_ROUNDS}) reached. Stop looping: tell the user which findings are still open and why.`);
  process.exit(3);
}
const major = findings.some((f) => f.severity === 'P0' || f.severity === 'P1');
save({ ...s, baseline: base, rounds: round, dismissed, major, failed: undefined, pending: true, gateBlocks: 0 });
console.log(explicit
  ? 'One-off review against an explicit base; the loop state was not changed.'
  : major
    ? 'Fix the real ones, then run this script again with --self-reviewed. Use --dismiss "<title>: <why>" for any you are sure are wrong.'
    : 'All findings are P2. Fix the real ones, then run `node scripts/codex-review.mjs accept` (no Codex round) instead of re-reviewing.');
process.exit(1);

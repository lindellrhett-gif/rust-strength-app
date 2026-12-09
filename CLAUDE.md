# Rust Strength: notes for Claude

## Codex review loop


Every code change Claude makes in this repo is checked before the work is called done. Claude usage is
plentiful and Codex usage (Rhett's ChatGPT plan) is not, so do all the free work first and send Codex as
little as possible. Run the script with `cd <repo root> && node scripts/codex-review.mjs` and a Bash
timeout of 1200000 ms. Markdown, `docs/` and lockfiles don't count as code.

1. **Free checks.** The script runs the checks in `.codex-review.json` (or the repo's typecheck and test scripts) first. Exit 4 means one failed: fix it.
   If the failure is pre-existing and not from your change, re-run with `--skip-checks` and say so.
2. **Your own review.** Exit 5 means you haven't reviewed it yet. Run the `code-review` skill on the
   current diff (or read the whole diff critically), fix what it finds, and repeat until it's clean.
   Then re-run with `--self-reviewed`.
3. **Small changes stop here.** Under 15 changed lines, the script skips Codex and exits 0.
4. **One Codex pass** (medium effort). Exit 0 means clean; you are done.
5. **Findings (exit 1).** Check each one against the code, fix the real ones, and re-run the free checks.
   - All findings P2: run `node scripts/codex-review.mjs accept` to close the loop without another Codex round.
   - Any P0/P1: re-run with `--self-reviewed` for a second Codex pass that checks the fixes.
   - A finding you're sure is wrong: add `--dismiss "<title>: <why>"` so Codex isn't asked about it again.
6. **Cap.** Two Codex rounds at most (exit 3). Then stop and tell Rhett which findings are still open.
7. **Exit 2** means Codex couldn't run (not logged in, usage limit, cloud container). Say so in your reply.

Batch your work: finish the whole task, then run the loop once, rather than after every small edit.

Locally this is enforced by hooks in `.claude/settings.json`: a SessionStart hook records where the
session began, and a Stop hook blocks finishing while code changed since the last clean pass. Only
changes made during the session count, so Rhett's own uncommitted work is not pinned on you.
`node scripts/codex-review.mjs status` shows what would be reviewed. Env overrides:
`CODEX_REVIEW_EFFORT` (default medium), `CODEX_REVIEW_MAX_ROUNDS` (2), `CODEX_REVIEW_MIN_LINES` (15).

On a Windows PC, run `scripts/setup-codex-windows.ps1` once (installs Git, Node and the Codex CLI,
clones the repo, signs in to Codex, keeps the PC awake). The script finds npm's Codex on Windows itself.

### Cloud threads and pull requests

Cloud containers have no Codex login. Do steps 1 and 2 there as usual (the script still runs the
checks, then exits 2 at the Codex step). Codex then reviews the PR on GitHub once it's opened. Read its
comments with `gh pr view <n> --comments` and
`gh api repos/lindellrhett-gif/rust-strength-app/pulls/<n>/comments`, fix the real findings, and push.
Don't ask Codex to re-review (`@codex review`) unless it found a P0/P1, and at most once.

## Git rules

- Commit as `Rhett Lindell <lindellrhett@gmail.com>` with no Claude or AI attribution lines.
- Push only when Rhett has said to.

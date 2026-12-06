# Agent Verification Traps

Every trap below was hit for real in this repo, by an agent that believed it had verified its
work. Each one shares a shape: **the check ran, it came back clean, and it was measuring the
wrong thing.** A green result is only evidence if you know what would have made it red.

Read this before reporting work as verified, and before acting on a report someone else
verified.

## 1. Run tests with the repo's Vitest config

There is **no `vitest.config.*` at the repo root**. A bare `npx vitest run <paths>` therefore
runs with Vitest's defaults and none of this repo's setup:

- `resolve.alias` for `@/` and `@renderer` → renderer files fail at import
- `define: ORCA_FEATURE_WALL_ENABLED` → modules reading it throw at import
- `hookTimeout: 60s` / `testTimeout: 30s` → slow integration cases fail on the 5s defaults

```sh
npx vitest run --config config/vitest.config.ts <paths>   # correct
npm test                                                   # also correct
```

**Why it fools you:** main-process tests using only relative imports pass either way, so the
command looks like it worked. The renderer failures read as real regressions — they arrive as
`FAIL <file> [ <file> ]`, the collection-error form, not as assertion failures.

**Tell:** a suite you did not touch "breaks", and the failures are collection errors rather
than assertions. Re-run with the config before believing it.

## 2. Judge a delegated report by its artifact, not its summary

A worker's `worker_done` body is a summary. When its payload carries a `reportPath`, that file
is the record — the summary compresses away exactly the specificity you need to check a claim.

**What happened:** a worker's summary said "the early return that kills `repair`". Its report
said the precise thing: `findTrustedCodexSessionResume` returns `null` for every non-empty
stale `transcriptPath` _before_ the block that constructs `repair`. The summary was checked,
judged wrong, and publicly contradicted. The report was right.

**Rule:** read `reportPath` before accepting, rejecting, or acting on a worker's conclusion.
Never contradict a worker from its summary alone.

## 3. Verify the claim that was made, including its callers

A value can be constructed and still be unreachable. Checking the function that builds it
proves nothing if an earlier return in its caller means that branch never runs.

**What happened:** the end of a rescan function does construct `repair`, which "confirmed" the
field was alive. But the same function returns early whenever a recorded path exists, and
`repair` is only attached when a recorded path exists — mutually exclusive. The field was dead
code, and a `grep` for consumers found one that also could never fire.

**Rule:** for a reachability claim, trace entry conditions, not construction sites. A consumer
existing in the source is not evidence that it runs; check what its input requires.

## 4. A new test proves a fix only if it fails without it

A test written alongside a change usually passes on both sides of that change. Run it against
unmodified code first; if it passes there, it is a guard, not a regression test, and should be
described as one.

With the fix still uncommitted in the working tree:

```sh
git stash push -- <changed source files>                                # keep the test staged
npx vitest run --config config/vitest.config.ts <test>                  # must FAIL
git stash pop
npx vitest run --config config/vitest.config.ts <test>                  # must PASS
```

If the fix is already committed, revert the source file to the base commit instead — a bare
`git stash` on a clean tree stashes nothing and the run gives a false green.

CI runs this for you on a PR titled `fix:`, `fix(...)` or `fix!:`: the `fix PR proof` job in
`pr.yml` (which `verify` needs) runs the PR's added and changed vitest files on the merge base with
its non-test changes reverted, and fails when they all pass there. On any other PR that changes a
vitest file it runs the same proof as a report that never fails, and every run lists each test red
on the base in its summary and in the `fix-pr-proof` artifact. The job also flags weakened
assertions on every PR. A `Fix-proof exemption: <reason>` line in the PR body excuses either; what
the job does is in [`ci-merge-queue.md`](./ci-merge-queue.md#what-runs-where). Run it locally on a
clean tree with `pnpm run check:fix-pr-proof -- --base origin/main --title "fix: …"`.

This is Q1 of [`upstream-pr-adoption.md`](./upstream-pr-adoption.md), and it applies to work
written here, not only to adopted PRs.

## 5. Ambient environment leaks into test assertions

CLI tests read `process.env` directly, and agent panes export Orca's own variables. A test
asserting an exact payload will pass or fail depending on who runs it.

`ORCA_TERMINAL_HANDLE`, `ORCA_PANE_KEY`, and `ORCA_AGENT_LAUNCH_TOKEN` are all exported into
managed agent terminals. Any test touching a code path that reads one must delete it in
`beforeEach` and restore the original in `afterEach`.

**Tell:** an assertion diff showing a real-looking UUID or handle you never wrote in the test.

The worst case so far went past assertions and onto the network. `CODEX_HOME` is exported into
managed agent terminals, and `codex-fetcher` resolves its home as
`options?.codexHomePath ?? process.env.CODEX_HOME ?? join(homedir(), '.codex')` — so two rate-limit
suites read the developer's real `auth.json` and sent that access token to `chatgpt.com`. CI has no
`auth.json`, so CI stayed green and only developers saw red. Isolating `HOME` proves nothing when a
more specific variable overrides it (ORCA-312).

**Second tell, and the one that matters:** four of those ten tests failed; the other six reached the
network and passed. A survey of which tests fail cannot find this class. Block the capability —
stub `fetch` and assert it was never called — rather than reading the failures.

## 6. New tracked docs need a `.gitignore` allow-list entry

`docs/**` is ignored with an explicit allow-list. A new file under `docs/reference/` is
invisible to `git add` unless it is allow-listed — `git status` simply will not show it, so the
work looks committed and is not.

Add `!docs/reference/<file>.md` to `.gitignore` alongside the existing entries, and link the
doc from `AGENTS.md` or `README.md` so it is discoverable.

## 7. Piping a long-running process through `head` kills it

`npm run dev | head -60` gives `head` its 60 lines, then `head` exits, then the dev server dies
of `SIGPIPE` — reported as a clean `exit code 0`, which reads as success.

Redirect to a file and read the file:

```sh
npm run dev > /tmp/dev.log 2>&1 &
```

The same applies to any `--wait`, `tail -f`, or watch command you filter through a
head-terminated pipeline.

## 8. A pipeline reports the last command's exit status

Different from #7: nothing is killed and no signal is involved. `cmd | tail` simply returns
**`tail`'s** status, which is 0 whenever `tail` itself succeeds — so the failing command's exit
code is discarded before you ever see it.

```
npx vitest run <failing file>          exit=1   Tests 1 failed (1)
npm test -- <failing file>             exit=1   Tests 1 failed (1)
npm test -- <failing file> 2>&1 | tail exit=0   <- the status of tail
```

This produced a real wrong conclusion here: a full `npm test` read through `| tail -30` reported
`Tests 4 failed | 54543 passed` alongside `exit code 0`, which was filed as a bug against the test
runner (ORCA-312). Unpiped, the same suite exits `1`. The runner was always honest.

Read the `Tests …` summary line rather than the exit code — that habit is right, and it is right
for this reason, not because vitest lies. When the exit code itself is what you are testing:

```sh
npm test > /tmp/test.log 2>&1        # then read the file
set -o pipefail                      # or make the pipeline report the first failure
```

One exception to "read the `Tests` line": `npm test` runs under the hang watchdog
(`config/scripts/run-vitest-with-hang-watchdog.mjs`). After 180 s with no output it kills the run,
exits `124`, and ends with `Vitest hang: run killed by the watchdog, never finished: <file>`. That
last line outranks any `Tests` line above it: the watchdog's probe signal can end the stalled child
and let vitest print a green summary just before the kill (ORCA-1123). A bare `npx vitest run` has
no watchdog, so a worker blocked in `spawnSync` hangs it with no output at all.

The same applies to `&&` chains inside an npm script: a project appended after a passing one still
gates the whole script, but only if you are reading the script's own status and not a filter's.

## 9. "Flaky" is a hypothesis, not a verdict

A test that fails in the full suite and passes in isolation has told you _where_ the failure lives
(shared load, ordering, timers), not that it is harmless. Dismissing it is how a real
concurrency bug hides for months behind the word "flaky".

You own every failure in your run, including ones you did not cause. If it is out of scope to fix,
say so plainly and leave it tracked with the evidence you already gathered — the full-suite
failure, the isolated pass, and the run conditions. Never let it disappear into a sentence.

The same rule covers anything handed to you: a delegated worker's report, an upstream PR, another
agent's "verified". Review it before building on it _or_ contradicting it.

## 10. A red check is not the same as a failed test

`gh pr checks` prints `fail` for a job killed by `timeout-minutes`, a job whose setup step
failed, and a job with a red assertion alike. Reading the check name tells you none of them
apart — a "red specs" list handed to a worker once included a spec that never ran, because its
shard's `Install Electron package binary for tests` step failed and `Test shard` was `skipped`.

**Tell:** a failed job with no failing test in the log, or a shard whose duration sits at its
`timeout-minutes` cap.

**Rule:** read the class off the run summary page before naming a spec. The `ci failure class`
job classifies every non-successful job in the run from its API signals — see
[`ci-failure-classification.md`](./ci-failure-classification.md). `cancelled` is never a failed
test; `skipped` is never a red spec.

## The common rule

Before reporting something verified, answer one question: **what would this check have shown if
the thing were broken?** If the answer is "the same output", the check is decoration. Replace it
or say plainly that the claim is unverified.

# PR checks: per-push set and merge queue

`ab2webco` is on GitHub Free, which allows 20 concurrent Actions jobs across the org (5 of them
macOS). Each push to a PR used to schedule about 45 jobs from `pr.yml`. With about 13 open PRs, runs
sat queued for 2 hours or more, and each merge from `main` into a branch restarted its run
(ORCA-932). The checks are now split by event. None were removed.

## What runs where

`pr.yml` runs on `pull_request` and on `merge_group`.

| Job                                                  | PR push            | Merge queue                                             |
| ---------------------------------------------------- | ------------------ | ------------------------------------------------------- |
| static analysis, root directory guard, typecheck     | yes                | yes                                                     |
| ubuntu-26.04 shells                                  | yes                | yes                                                     |
| unit tests (`tests node 24 n/N`)                     | 8 shards           | 16 shards                                               |
| detect e2e scope + `e2e (<mode>)`                    | changed specs only | scope from the queued diff (full suite or area's specs) |
| Git compatibility, shell contracts, cli subprocess   | —                  | yes                                                     |
| managed hooks on Node 18, Claude hooks on Python 3.9 | —                  | yes                                                     |
| cross-version wire compatibility                     | —                  | yes                                                     |
| package, package (windows), Windows platform tests   | —                  | yes                                                     |
| orca-game mod (plugin validate and test, Linux)      | when it changed    | — (Windows platform tests run both)                     |
| fix PR proof (weakened-assertion scan, fix proof)    | yes                | scan only                                               |
| `verify`, ci failure class                           | yes                | yes                                                     |

`orca-game mod` runs when the push's diff touches `resources/claude-plugins/orca-game/`, the
`install-claude-code` action that pins Claude Code for it and E2E, or `pr.yml`; the `detect e2e
scope` job matches those paths, so any other push schedules no runner for it (ORCA-1270).

`fix PR proof` scans every PR's changed vitest test files for a removed `expect`, a loosened
matcher and a test changed to `skip` or `todo`, each named with `file:line` in the run summary. On a
PR titled `fix:`, `fix(...)` or `fix!:` it also runs those test files on the merge base with the
PR's non-test changes reverted: a fix PR whose tests all pass there fails. Any other PR that changes
a vitest file gets the same run as a report only, flagged but never failed, and the job installs
dependencies only when the PR changes one. Each run lists every test red on the base and uploads
`fix-pr-proof.json` (PR head sha, merge base, per-file and per-test results, verdict) as the
`fix-pr-proof` artifact, so the lead reads the proof from CI, not from a member's worktree
(ORCA-1596). A
`Fix-proof exemption: <reason>` line in the PR body excuses both; re-run the job after adding it,
since the script reads the body from the API rather than the push's payload, which a re-run reuses
(ORCA-1571). Tests under `mobile/src` run from `mobile/` with its own vitest config, and the job
installs `mobile/` only when the PR changes one (ORCA-1727). E2E specs are listed as not checked. In the merge queue it
runs only the scan, because the PR's own push already ran the proof (ORCA-1511).

`packaged-plugin-seal.yml` now runs on `merge_group` (and `workflow_dispatch`). A merge group
carries no `paths` filter, so its `detect plugin seal scope` job applies the old path list, and the
three seal runners start only when one of those paths changed.

A push to an ordinary PR schedules at most 16 `pr.yml` jobs, plus `pr-test-loc`.
`config/scripts/pr-workflow-merge-queue.test.mjs` asserts the count stays under 20. The workflows
that only run when their own paths change (`mobile.yml`, `computer-e2e.yml`,
`skill-update-roundtrip.yml`) are not part of that count and still run on the push.

## Runner images

`ubuntu-latest` rolled to Ubuntu 26.04 on 2026-11-18, so every Linux job names its image
(ORCA-1280). Most name `ubuntu-24.04`. These run on `ubuntu-26.04`:

- `ubuntu-26.04 shells` runs the tests that read the image itself: the bash wrappers under 26.04's
  `/etc/profile`, `orca-cli-resolver` against its `/usr/bin` and `/bin`, and the live fish tests.
- Claude hooks on Python 3.9 installs 3.9 with uv, because setup-python has no 3.9 build for 26.04
  (ORCA-1285).
- Git compatibility builds Git 2.25.5 with `-std=gnu17`: 26.04's gcc defaults to C23, where 2.25.5
  does not compile (ORCA-1285).
- package builds node-pty in a manylinux_2_28 container, because a build on 26.04 itself needs
  glibc 2.42, above the 2.31 floor (ORCA-1285). See `linux-glibc-compatibility.md`.

The fish lanes need fish **4.3 or newer**. fish arms DECSET 2031 around its prompt and re-queries
OSC 11 on handoff only since 4.3, so an older fish leaves the #9993 and #13892 tests nothing to
guard. Ubuntu 26.04's own fish is 4.2.1 and 24.04's is 3.7. Both lanes install the pinned release
from `config/scripts/install-fish4-release.sh` when apt leaves anything older, and
`require-fish4.sh` fails the job below the floor.

## Docker Hub images

Docker Hub refuses anonymous pulls from the runners at times (401 or 429, ORCA-1784), so no
merge-queue job depends on it alone. The jobs that build a Docker Hub base (package's headless
serve shutdown check, the SSH Docker E2E) first run `config/scripts/use-docker-registry-mirror.sh`,
which makes the daemon try mirror.gcr.io before Docker Hub. Git compatibility pulls its
`alpine/git` images by digest through `config/scripts/pull-git-compat-image.sh`.
`docker-hub-mirror-workflows.test.mjs` fails when a new Docker step lacks the mirror. Pin a new
base by digest and check mirror.gcr.io serves it.

## E2E on a push

`select-pr-e2e-scope.mjs --defer-full-suite` is what a PR push runs:

- If the PR changed a spec, that spec runs on one runner (`changed-specs`), even when the PR also
  touched a full-suite path.
- If the PR touched a full-suite path or a mapped renderer area and no spec, the push reports
  `e2e (merge-queue)` and the job is skipped. The queue runs the full suite or the area's specs.
- Otherwise nothing runs (`none`), as before.

The merge queue runs the script without the flag, on the queued diff
(`merge_group.base_sha..head_sha`), so the rules for when the full suite gates a merge are the same
as before this change.

## Renderer areas in the merge queue

`src/renderer/**` is not a full-suite path: it would trigger on nearly every PR. A renderer change in
an area listed in `RENDERER_AREA_SPECS` instead runs that area's specs in `changed-specs` mode,
together with any changed spec:

| Renderer area                                                | Specs                            |
| ------------------------------------------------------------ | -------------------------------- |
| `src/renderer/src/components/team-scene/`, `.../team-panel/` | `tests/e2e/team-panel-*.spec.ts` |

Any other renderer area still selects `none`. The gap is measured: #1186 (ORCA-1185) fixed the
ride timer behind a red `team-panel-building.spec.ts` with a team-scene-only diff, and merge-group
run 43318228413 reported `E2E scope: none`, so the spec it fixed never ran before merge. Add an
area when a queue red shows it escaping, not before. The team-panel family is 34 specs, which
`split-changed-e2e-specs.mjs` puts on 6 shards.

## `verify` in both paths

`verify` is the one required check, and it means something different for each event:

- **PR push.** The fast set must succeed. The merge-queue set must be `success` or `skipped`.
- **Merge queue.** Every job must succeed. A skipped merge-queue job fails `verify`.

E2E keeps its existing rule in both: `skipped` passes only when the scope detector succeeded. So a
PR whose push is green still cannot reach `main` until the full set passes on the merged result.

## Repo settings the owner applies

None of this takes effect until the `main` ruleset turns the merge queue on:

1. **Settings → Rules → Rulesets →** the ruleset that targets `main` (create one if there is none).
2. **Require status checks to pass:** `verify`, source GitHub Actions. Keep it required.
3. **Require merge queue:** on. Merge method: squash. Suggested values are build concurrency 1,
   minimum group size 1, maximum group size 5, and status check timeout 90 minutes, enough for the
   full E2E suite.
4. Optional: also require the `packaged plugin seal (...)` checks. A skipped job counts as passing
   for a required check, so this only blocks when the seal ran and failed.

Until step 3 is applied, the `merge_group` jobs never run, and a PR merges after only the per-push
set. That is weaker than before this change, so apply the ruleset when this merges.

`gh pr merge <n> --auto --squash` keeps working. Once the PR's `verify` is green, GitHub adds the PR
to the queue. No hook sees the merge land: the lead's coordinator sweep moves the ticket to `Done`
on its next tick ([the ticket lifecycle](./working-process.md#ciclo-de-vida-de-un-ticket)).
`main-merge-guard.py` still requires `verify` in the ruleset.

## Costs and limits

- A PR push runs half as many unit shards, so each shard takes about twice as long. The timeout went
  from 15 to 25 minutes.
- Windows, packaging and Git-version failures now show up only in the queue. When one fails, the
  queue removes the PR and the author fixes it on the branch.
- The scheduled `e2e.yml` run and the Lab Release gate do not change.

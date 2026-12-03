# Lab Release Smoke Check

**Not every release needs a candidate.** Cut one only when the change is critical *and* there is
something a person can actually exercise by hand — a visible behavior, a flow you can click
through. A candidate whose fix cannot be reproduced without force-killing the app is a ritual, not
a gate: it costs a release cycle and returns no information, and a checklist nobody can truly
execute produces false confidence, which is worse than none. For those changes the evidence is the
test that fails without the fix, run in both directions.

When you do cut one, run this against it before promoting. It exists because a build shipped where
**files would not open in the editor while a terminal was open** — a break in the most-used loop in
the app, invisible to 37k passing unit tests, and obvious within thirty seconds of using the real
thing. That is the shape of change a candidate catches: user-visible, hand-reachable, and outside
what unit tests cover.

Every item below is a whole-app interaction across a boundary unit tests do not cross: renderer
overlays, PTY lifecycle, the runtime socket, the updater. That is the only class of bug this
catches, and it is the class that reaches users.

## Cut and install the candidate

Before cutting it, the lead publishes the [release check](./release-check.md) page: what to test
per ticket, parity gaps, unfinished split plans and open escaped defects. Test from that list, then
run the checks below.

```sh
gh workflow run "Lab Release" -R ab2webco/orca-oss --ref main -f release_candidate=true
```

It publishes a real, downloadable release tagged `vX.Y.Z-lab.N.rc`, marked prerelease, with no
update nudge. It shows up on the repo's releases page like any other release, badged
**Pre-release**. Ordinary update checks exclude that tag shape, so no user receives it.

Two ways to get it onto your machine:

- **From the app** — **Alt+Shift+click** (⌥+⇧+click) *Check for Updates*. That modifier is the only
  in-app route to this channel, and it exercises the real auto-update path.
- **By hand** — download the installer from the release page and install over your current build.

> **The exclusion protects only installs that already have it.** It shipped in `1.4.152-lab.35`;
> anything older resolves an RC tag as an ordinary update and will offer it. This already
> happened: a machine still on `lab.33` was offered `lab.36.rc` minutes after it was cut.
>
> "A release carrying the exclusion has shipped" is **not** the condition — the condition is that
> every install is on it, and you cannot verify that from here. Before cutting an RC, confirm the
> machines you know about are on `lab.35` or newer, and accept that any you do not know about are
> exposed. If that is not acceptable, RCs belong in a separate repository, which the updater never
> reads at all.

## Validated end to end (2026-07-27, `v1.4.152-lab.37.rc`)

The channel was proven on real installs against the real feed, not a mocked one. All four
preconditions held at once, which is what makes the result unambiguous: the candidate was fully
published (15 assets, `latest-mac.yml` present), it was strictly newer than the installs under
test, and both installs carried the exclusion.

| Install | Action | Result |
| --- | --- | --- |
| `lab.35` | plain *Check for Updates* | "up to date" — the candidate is never offered |
| `lab.36.rc` | ⌥+⇧+click | offers `1.4.152-lab.37.rc`, installs over the real update path |

Two earlier attempts proved nothing and are worth remembering as the shape of a bad test: the
first was run with ⌥ instead of a plain click, and the second landed while the candidate's assets
were still uploading, so the updater would have skipped it for a second, unrelated reason. Both
returned "up to date" — the same output a broken exclusion would produce.

## The checks

Confirm the title bar shows the `.rc` version before starting — otherwise you are testing the
build you already had.

| # | Check | Broken looks like |
| --- | --- | --- |
| 1 | Open a file from the sidebar with **no** terminal open | Editor stays blank |
| 2 | Open a terminal, then open a different file | Editor blank or shows the terminal — **this is the regression that shipped** |
| 3 | Switch worktrees, open a file in the second one | Wrong file, wrong worktree, or blank |
| 4 | Type in a terminal, then click a file, then click back into the terminal | Keystrokes land in the wrong pane, or focus does not return |
| 5 | Launch an agent (`claude`, `codex`) from the UI in a worktree | Terminal never reaches a prompt |
| 6 | `orca status --json` from a terminal inside the app | `Orca is not running` while it plainly is |
| 7 | Open the editor on a large file, scroll, and edit | Freeze, or the scroll position jumps |
| 8 | Quit and relaunch; confirm tabs and terminals come back | Lost session, orphaned PTYs |
| 9 | Open **Feedback**, type a line, submit | It posts silently instead of opening `github.com/ab2webco/orca-oss/issues/new` prefilled — or the composer opens empty (ORCA-192) |
| 10 | Read the **What's New** card after the update lands | It describes a version we never shipped, or reads `chore(release): bump version to …` (ORCA-192) |
| 11 | Pin an agent to an account (`--claude-account`) while an unpinned Claude is live elsewhere | Refused with "Close the running global Claude terminal" — the refusal must name the blocking pane, and a *different* account must be allowed (ORCA-190) |
| 12 | Dispatch a task to a freshly created agent pane | The preamble is swallowed and the run sits `dispatched` with no heartbeat; it must either arrive or fail visibly within the deadline (ORCA-191) |

Checks 2 and 4 are the ones that would have caught the shipped bug. Do not skip them because they
feel trivial — that is precisely why nothing else covered them.

Checks 9 to 12 exist because each one shipped broken once. 9 and 10 sent users to upstream; 11
locked every managed account behind an unrelated terminal; 12 left a worker silently dead for 50
minutes while the coordinator reported it as working. None of the four is covered by any automated
suite — they are all runtime behaviour against a real build, which is why they belong here.

## Promote

Only after every check passes:

```sh
gh workflow run "Lab Release" -R ab2webco/orca-oss --ref main -f release_candidate=false
```

The promoted build takes the **next** number: `lab.36.rc` validated → ships as `lab.37`. That is
required, not cosmetic — `lab.36.rc` outranks `lab.36` in semver, so reusing the number would leave
every RC tester unable to update to the build they just validated.

## If a check fails

Do not promote and do not patch on top of the RC tag. Fix on `main`, then cut a fresh RC — it takes
the next number again. An RC is disposable; a release that reached users is not.

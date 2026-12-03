# Release check

Before the owner tests a release, the lead runs `pnpm release:check` (flags: `--from`, `--to`,
`--section what-to-test|escapes`, `--json`, `--no-plane`) and publishes the page, so nothing merged since the last final
`vX.Y.Z-lab.N` tag is forgotten or half done (ORCA-1339).

Tickets and PRs come from each squash subject's trailer, `… (ORCA-123) (#456)`. PR bodies and
files come from one `gh api graphql` call per 40 PRs, since the GitHub budget is shared.

| Section                                                                                                   | Flagged                         |
| --------------------------------------------------------------------------------------------------------- | ------------------------------- |
| What to test: each PR's `## What to test` line, by ticket                                                 | **no what-to-test line**        |
| Merged without live verification: `Verified live: no - …`, or an older body's unchecked manual-test box   | every PR not marked `yes`       |
| User-visible changes: non-test files under `src/renderer/`, `mobile/src/`, `mobile/app/`, or captures     | **no captures**                 |
| Parity: each port's gaps in [`release-parity.md`](./release-parity.md), and its rows changed in the range | every `partial` or `no` row     |
| Multi-PR tickets with a part left: each ticket's split plan, read from Plane                              | **neither merged nor ticketed** |
| Escaped defects: open `release-escape` tickets in Plane, and those filed since `--from`                   | **no check named**              |

A capture is an image or video under `## Visual Proof`; a ticket or doc link is not one. Emails,
home-directory paths and `.local`/`.lan`/`.internal` host names in copied PR text print as
`[email]`, `[path]` and `[host]`; a bare host name is not detectable, so `What to test` never names one.

## Split plans

The multi-PR section reads each ticket in the range with `orca plane issue <id> --comments --json`,
so it runs only in an Orca terminal or with `ORCA_CLI_COMMAND` set; `--no-plane` skips it, as the
Lab Release workflow must. A plan is the newest ticket comment (or the description) whose first line
says `plan` and that has two or more part lines starting `P<n>`:

```text
# ORCA-123 plan: two PRs
P1 (~200) the store and its CLI
P2 (~150) the panel -> ORCA-130
```

Mark each part in a later comment, one sentence per part, since a `#<pr>` or `ORCA-<id>` belongs to
the nearest part named before it in its sentence: `P1 merged in #456.`, `P2 -> ORCA-130.`,
`P3 dropped: <why>.` A part is merged once its PR's squash commit is in `--to` and that subject
names the ticket, since this fork's history also holds upstream PRs with the same numbers. A
ticketed part is listed until its ticket is done or cancelled. A plan written in another shape, such
as `PR1 #456` inline, is not read. Plane reads run 4 at a time and retry twice, since the runtime can
drop one of many back-to-back CLI calls; a ticket still unread prints **Plane not read**.

## Parity

[`release-parity.md`](./release-parity.md) lists, for each feature that exists in two forms, the
original's behaviours and whether the port has each one. The section reads the table at `--to`,
lists every row whose port is `partial` or `no`, and every row added or changed since `--from`, by
comparing the table at both refs. It needs no Plane or GitHub, so it also runs with `--no-plane`.
A PR that changes either form updates its row and names it on the template's `Parity:` line.

## Escaped defects

A defect the owner finds after a release is a Plane ticket with the `release-escape` label, kept in
Plane because this repo is public. One comment names the check that should have caught it, on a line
that starts `Missed by:` and then one of `what-to-test`, `parity`, `smoke`, `e2e`, `unit`, `review`
or `none`, then which one:

```text
Missed by: parity: Desktop -> phone, "The team scene"
Missed by: e2e: a team-scene spec at 390 px
Missed by: none: only a real paired host shows it
```

The section reads the label with one `orca plane search` and lists every open escape, and every
closed one filed since `--from`, with its check; one with no `Missed by:` line is flagged. Only the
projects of the tickets in the range count, since the search spans every connected Plane project.
`--section escapes` prints this section alone, without reading GitHub: the review playbook has
reviewers read it, so the next PR in that area adds the missing check.

## The page and the release notes

The lead's **Release** action in `orca.yaml` runs the check from an up-to-date `main`, shares the
Markdown with `orca artifacts share` and sends the owner its link before an RC or a release is cut,
so the owner tests from the page and every flagged line has an answer.

The Lab Release workflow builds the notes' **Qué probar** section with
`release-check.mjs --section what-to-test --no-plane --to <tag>`: the same lines, read with the
workflow's `GITHUB_TOKEN` (`pull-requests: read` on the `finalize` job), from the last final tag.
If the script fails, the release still publishes, with a warning in the log and a line in the notes
saying the list could not be built. `config/scripts/lab-release-what-to-test.test.mjs` runs that
step against a scratch repository.

# Release check

Before the owner tests a release, the lead runs `pnpm release:check` (flags: `--from`, `--to`,
`--section what-to-test`, `--json`) and publishes the page, so nothing merged since the last final
`vX.Y.Z-lab.N` tag is forgotten or half done (ORCA-1339).

Tickets and PRs come from each squash subject's trailer, `… (ORCA-123) (#456)`. PR bodies and
files come from one `gh api graphql` call per 40 PRs, since the GitHub budget is shared.

| Section                                                                                                 | Flagged                   |
| ------------------------------------------------------------------------------------------------------- | ------------------------- |
| What to test: each PR's `## What to test` line, by ticket                                               | **no what-to-test line**  |
| Merged without live verification: `Verified live: no - …`, or an older body's unchecked manual-test box | every PR not marked `yes` |
| User-visible changes: non-test files under `src/renderer/`, `mobile/src/`, `mobile/app/`, or captures   | **no captures**           |

A capture is an image or video under `## Visual Proof`; a ticket or doc link is not one. Emails,
home-directory paths and `.local`/`.lan`/`.internal` host names in copied PR text print as
`[email]`, `[path]` and `[host]`; a bare host name is not detectable, so `What to test` never names one.

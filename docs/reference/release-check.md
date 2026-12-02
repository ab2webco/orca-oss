# Release check

Before the owner tests a release, the lead runs the release check and publishes its page, so
nothing merged since the last release is forgotten or half done (ORCA-1339).

```sh
pnpm release:check > release-check.md     # from the last final lab tag to HEAD
pnpm release:check --from v1.4.160-lab.120 --to main
pnpm release:check --section what-to-test  # only the list the release notes take
```

- **Range**: from the newest final tag `vX.Y.Z-lab.N` (`.rc` skipped) to `HEAD`. Tickets and PRs
  come from each squash subject's trailer, `… (ORCA-123) (#456)`.
- **PR bodies and files**: one `gh api graphql` call per 40 PRs, since the GitHub budget is shared.
  A failed batch is named on stderr and its PRs show **PR body not read**.

| Section                                 | From                                                                             | Flagged                   |
| --------------------------------------- | -------------------------------------------------------------------------------- | ------------------------- |
| What to test                            | each PR's `## What to test` line, by ticket                                      | **no what-to-test line**  |
| Merged without live verification        | `Verified live: no - …`; in an older body, the unchecked _I manually tested_ box | every PR not marked `yes` |
| User-visible changes and their captures | non-test files under `src/renderer/`, `mobile/src/`, `mobile/app/`, or captures  | **no captures**           |

A capture is an image or video under `## Visual Proof`; a link to the ticket or a doc is not one.

The text is copied as each PR wrote it, so a PR's `What to test` never names hosts, accounts,
emails or local paths.

## ELI5

<!-- Simple high-level explanation -->

## What Changed

<!-- Describe the change clearly and keep scope tight. -->

## Why

<!-- What problem does this solve, and why is this approach right? -->

## Linked Issue

<!-- Link the issue this PR addresses, there should ALWAYS be one: a Plane ticket (`ORCA-<n>`), a GitHub or GitLab issue (`#<n>`), or the tracker's URL -->

Fixes ORCA-

## Risk and rollback

<!-- What could break, and who or what would notice first (a CI job, a user, the lead)? -->
<!-- How to revert: usually "revert the squash commit". Say so when a revert is not enough: a data migration, a published wire or protocol change, a release already shipped, a setting written to users' files. -->

## Visual Proof

<!-- REQUIRED for UI / behavior changes. Please attach a BEFORE and AFTER that can easily tabbed/switched. Use videos for when appropriate over screenshots -->
<!-- If there is truly no visual or interaction change, write exactly: `N/A` and briefly say why. -->
<!-- For attachments NEVER add directly to the PR files (do not commit to files), use `gh image` extension or drag + drop (works for any attachment) -->

## What to test

<!-- One line the owner follows on the release build to see this change work, or `N/A: <why>` when there is nothing to see. The release check lists it and the release notes take it. -->
<!-- Then `Verified live: yes`, or `Verified live: no - <what you did not run for real>`. -->

Verified live:

<!-- A feature with two forms (2D and 3D team scene, desktop and phone, local and paired host): update its row in docs/reference/release-parity.md and name the row, or `n/a`. -->

Parity:

## Testing

<!-- How did you verify this? Steps a reviewer can follow. Which platforms did you actually test (macOS / Linux / Windows / SSH)? -->

- [ ] I manually tested these changes locally
- [ ] Automated tests added/updated, or explained why not below

## Review

Ensure no issues in: Security, Cross-platoform support (Linux, Windows, Mac), Remote SSH, Mobile, general backwards compatibility, performance

## Checklist

- [ ] This PR is small and focused
- [ ] I explained what changed and why (including ELI5)
- [ ] Before/after screenshots or videos attached for UI changes, or `N/A` with reason
- [ ] Self-reviewed for correctness, security, and performance
- [ ] Cross-platform, SSH/remote, and path/shortcut impact considered (or N/A)
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` pass (or CI will cover; local preferred)

## Author

- X / Twitter: @your_handle
  <!-- Optional but appreciated -->

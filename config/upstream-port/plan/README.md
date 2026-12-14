# ORCA-1718 port file split (upstream v1.4.304)

Measured from the import closure of `src/renderer/src/components/native-chat` at the pinned
commit, stopping at files this repo already has, with a declared cut. Planning data: drop this
folder once every list is landed.

- `me-shared-verbatim.txt`: 1,833 `src/shared` files to copy verbatim (step 1).
- `me-shared-shims.txt`: 201 `src/shared` paths at the cut, our own files at upstream's path.
- `me-shared-hubs.txt`: 12 of our `src/shared` files the copies import that differ from upstream.
- `nibbles-renderer-verbatim.txt`: 2,416 renderer files to copy verbatim (step 2a).
- `nibbles-renderer-shims.txt`: 269 renderer paths at the cut, our own files at upstream's path.
- `nibbles-renderer-hubs.txt`: 47 of our renderer files the copies import that differ from upstream.

A copied file goes into `../verbatim-paths.txt` in the same commit; `pnpm run check:upstream-verbatim`
proves it. A shim never reaches a visible control: such controls stay hidden on our build.

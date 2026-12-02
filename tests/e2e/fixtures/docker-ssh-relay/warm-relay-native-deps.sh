#!/bin/sh
# Pre-caches the relay's native deps in the fixture image. WARM_STEP_SECONDS exists so a test can run
# this against a fake npm.
set -u

# Why: each spec starts a fresh container, and one relay install there hit a stalled registry and ran
# into the 240 s command timeout (ORCA-1276). A warm cache plus prefer-offline keeps it off the network.
# Why 90: a healthy install takes about 5 s; with apt's worst passing case (~75 s) the build stays far
# inside the helper's 300 s docker build timeout.
step_seconds=${WARM_STEP_SECONDS:-90}
# Kept equal to RELAY_NATIVE_DEPS in src/main/ssh/ssh-relay-native-dep-versions.ts by a unit test.
node_pty_version=1.1.0
watcher_version=2.5.6

# Same wall-clock cap as install-pinned-packages.sh; `timeout` is missing where the unit test runs on macOS.
bounded() {
  "$@" &
  pid=$!
  (sleep "$step_seconds"; kill "$pid") >/dev/null 2>&1 &
  watchdog=$!
  status=0
  wait "$pid" || status=$?
  kill "$watchdog" 2>/dev/null || true
  return "$status"
}

work=$(mktemp -d)
cd "$work" || exit 1
printf '{"name":"orca-relay-warm","version":"1.0.0","private":true,"type":"commonjs","allowScripts":{"node-pty@%s":true,"@parcel/watcher@%s":true}}\n' \
  "$node_pty_version" "$watcher_version" > package.json
# The relay's own install: it fills npm's cache and, while building node-pty, node-gyp's headers.
if ! bounded npm install --ignore-scripts=false --omit=dev --no-audit --no-fund \
  "node-pty@$node_pty_version" "@parcel/watcher@$watcher_version"; then
  echo "warm-relay-native-deps: npm install failed or stalled; the relay will install from the network" >&2
fi
cd / && rm -rf "$work"

# Why prefer-offline: past the registry's 300 s max-age npm revalidates cached metadata online, so a
# warm cache alone still hung on a stalled registry when measured.
printf 'prefer-offline=true\n' >> "$HOME/.npmrc"

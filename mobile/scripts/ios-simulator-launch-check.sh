#!/usr/bin/env bash
# Installs a built OrcaLab.app on a new simulator of one iOS runtime, launches it and fails
# when the process is gone after the wait. Used by .github/workflows/mobile-ios-launch.yml.
#
# LAUNCH_CHECK_KILL_AFTER_LAUNCH=1 terminates the app right after launch, for the negative control.
# Usage: ios-simulator-launch-check.sh <app path> <runtime id> <device type id> <label> <out dir>
set -euo pipefail

app_path=$1
runtime_id=$2
device_type_id=$3
label=$4
out_dir=$5
bundle_id=com.ab2web.orca.mobile
wait_seconds=${LAUNCH_CHECK_WAIT_SECONDS:-25}

mkdir -p "$out_dir"
udid=$(xcrun simctl create "$label" "$device_type_id" "$runtime_id")
trap 'rm -f "${launch_mark:-}"; xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true; xcrun simctl delete "$udid" >/dev/null 2>&1 || true' EXIT

xcrun simctl boot "$udid"
xcrun simctl bootstatus "$udid" -b >/dev/null
xcrun simctl install "$udid" "$app_path"

app_alive() {
  [ -n "$1" ] && kill -0 "$1" 2>/dev/null
}

launch_mark=$(mktemp)
launch_output=$(xcrun simctl launch "$udid" "$bundle_id")
pid=$(printf '%s\n' "$launch_output" | awk -F': ' '/^'"$bundle_id"': /{print $2}')
echo "$label: launched $bundle_id as pid ${pid:-unknown}"
if [ "${LAUNCH_CHECK_KILL_AFTER_LAUNCH:-}" = 1 ]; then
  xcrun simctl terminate "$udid" "$bundle_id"
fi

for _ in $(seq 1 "$wait_seconds"); do
  sleep 1
  app_alive "$pid" || break
done

xcrun simctl io "$udid" screenshot "$out_dir/$label-after-launch.png" >/dev/null 2>&1 || true

if ! app_alive "$pid"; then
  # ReportCrash writes the report some seconds after the process is gone.
  for _ in $(seq 1 30); do
    reports=$(find "$HOME/Library/Logs/DiagnosticReports" -name 'OrcaLab*' -newer "$launch_mark" 2>/dev/null || true)
    [ -z "$reports" ] || break
    sleep 1
  done
  printf '%s\n' "$reports" | while IFS= read -r report; do
    [ -z "$report" ] || cp "$report" "$out_dir/"
  done
  echo "::error::$label: OrcaLab closed within ${wait_seconds}s of launch; see the crash log and screenshot artifacts."
  exit 1
fi
echo "$label: OrcaLab still running after ${wait_seconds}s"

# Negative control: the same probe must report a terminated app as gone, or a pass means nothing.
xcrun simctl terminate "$udid" "$bundle_id"
sleep 2
if app_alive "$pid"; then
  echo "::error::$label: the probe still sees pid $pid after terminate, so it cannot detect a crash."
  exit 1
fi
echo "$label: probe reports the terminated app as gone"

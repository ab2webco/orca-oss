#!/usr/bin/env bash
# Sourced by the lead's monitors: each printed line wakes the lead, so a tick prints only news.

# print_on_change <state file> <heartbeat seconds> <text>
# Prints <text> when it differs from the last text printed through <state file>, its leading
# HH:MM stamps aside, or when <heartbeat seconds> have passed since that print, so a dead
# monitor still shows as missing heartbeats. An empty or missing state file always prints.
print_on_change() {
  local state=$1 every=$2 text=$3 key last="" prev="" now
  key=$(sed -E 's/^([A-Z]+) [0-9]{2}:[0-9]{2} /\1 /' <<<"$text")
  now=$(date +%s)
  if [ -s "$state" ]; then
    last=$(head -n 1 "$state")
    prev=$(tail -n +2 "$state")
  fi
  if [ -n "$last" ] && [ "$key" = "$prev" ] && [ $((now - last)) -lt "$every" ]; then
    return 0
  fi
  printf '%s\n' "$text"
  { echo "$now"; printf '%s\n' "$key"; } >"$state"
}

#!/usr/bin/env bash
# What the coordinator must not forget: PRs green and unmerged, PRs red and unowned,
# worktrees left behind. --once emits SessionStart JSON, --tick prints one line, and no flag loops
# for the Monitor: each line wakes the lead, so the loop prints a line only when it changed, plus a
# heartbeat every ORCA_SWEEP_HEARTBEAT seconds so a dead monitor still shows (ORCA-1660).
set -uo pipefail
# shellcheck source=orca-cli.sh
source "$(dirname "${BASH_SOURCE[0]}")/orca-cli.sh"
# shellcheck source=print-on-change.sh
source "$(dirname "${BASH_SOURCE[0]}")/print-on-change.sh"

REPO="${ORCA_SWEEP_REPO:-ab2webco/orca-oss}"
ROOT="${ORCA_SWEEP_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
PROJECT="${ORCA_SWEEP_PLANE_PROJECT:-e665c0d5-22e7-495e-9ecf-3effee3ae370}"
INTERVAL="${ORCA_SWEEP_INTERVAL:-1800}"
HEARTBEAT="${ORCA_SWEEP_HEARTBEAT:-21600}"

sweep_line() {
  cd "$ROOT" 2>/dev/null || { echo "SWEEP: repo missing at $ROOT"; return; }

  local prs green held unverified red pending dirty stale board buckets gates review
  prs=$(gh pr list -R "$REPO" --state open --json number,url,title,mergeStateStatus,statusCheckRollup,baseRefName,body 2>/dev/null) || prs='[]'

  # Why game state: green and CLEAN is not ready while a member PR's review or policy holds it, and
  # Orca's one readiness rule (ORCA-1517) decides that; a PR no member owns has no verdict there.
  # Only its review and owner holds count: its cached CI may lag the live read above.
  gates=$(orca game state --json 2>/dev/null | jq -c '.result|objects|[.review,.agents[]?.review]
    |map(select(.ready?.verdict=="owner" or ([.ready?.blockedBy]|inside(["findings","running","unreviewed"]))))
    |map({key:(.url|ascii_downcase),value:(.ready.blockedBy//.ready.verdict)})|from_entries' 2>/dev/null)
  [ -n "$gates" ] || gates='null'

  # A running check has no conclusion, so "settled" is an allowlist: a denylist called a PR
  # mergeable while its E2E shards ran. Mergeable also needs verify SUCCESS and CLEAN, because
  # the rollup lists only checks that started, so accessory checks alone read green (ORCA-1103).
  # The rollup keeps superseded runs, so only each check's latest run counts: a cancelled run a
  # rerun passed read red (ORCA-1243). gh prints an unset time as year 1; no time means queued.
  # shellcheck disable=SC2016
  buckets=$(jq -c '
    def stamp: [.startedAt,.completedAt,.createdAt]|map(select(.!=null and .!="" and (startswith("0001-")|not)))|.[0]//"9999";
    def latest: [.statusCheckRollup[]?]|group_by([.__typename//"",.workflowName//"",.name//.context//""])|map(max_by(stamp));
    def states: [latest[]|(.conclusion//.state)];
    def red: states|any(. as $s|["FAILURE","CANCELLED","TIMED_OUT","ERROR","STARTUP_FAILURE","ACTION_REQUIRED"]|index($s));
    def running: states|any(. as $s|["SUCCESS","SKIPPED","NEUTRAL"]|index($s)|not);
    def verified: .mergeStateStatus=="CLEAN" and any(latest[];(.name//.context)=="verify" and .conclusion=="SUCCESS");
    def gate: $gates[(.url//"")|ascii_downcase]?;
    map(.number) as $open
    | map((([(.body//"")|scan("(?:#|/pull/)([0-9]+)")|.[0]|tonumber]|unique|map(select(. as $n|$open|index($n)))) - [.number]) as $after
      | {n:"#\(.number)", b:(if red then "red" elif running then "pending" elif verified|not then (if .mergeStateStatus=="DIRTY" then "" else "unverified" end) elif gate then "review" elif $after==[] then "mergeable" else "held" end), after:$after, gate:gate})' --argjson gates "$gates" <<<"$prs" 2>/dev/null)
  bucket() { jq -r --arg b "$1" '[.[]?|select(.b==$b)|if $b=="review" then "\(.n)(\(.gate))" elif .after==[] or $b!="held" then .n else "\(.n)(after-\(.after|map("#\(.)")|join(",")))" end]|join(" ")' <<<"$buckets" 2>/dev/null; }
  green=$(bucket mergeable) held=$(bucket held) unverified=$(bucket unverified) red=$(bucket red) pending=$(bucket pending)
  review=$(bucket review)
  # Why `?`: with game state unread, mergeable was not checked against any review.
  [ "$gates" = 'null' ] && review='?'

  # Leftover means: no open PR AND nothing unpushed to show for it. A worker still
  # committing has neither, and main never has a PR — flagging either is noise that
  # trains you to ignore the line.
  local live terminals
  terminals=$(orca terminal list --json 2>/dev/null | jq -c '[.result.terminals[]?]' 2>/dev/null)
  [ -n "$terminals" ] || terminals='[]'
  live=$(jq -r '[.[]|select(.liveness=="running")|.worktreePath]|join("\n")' <<<"$terminals" 2>/dev/null)

  # Unshipped: commits past main, no PR, untouched for a day. Skipping these as "in progress"
  # left ORCA-560 finished and invisible for three days (ORCA-562).
  stale=""
  local unshipped="" now last pr_state based tag
  now=$(date +%s)
  while read -r path branch; do
    [ -z "$branch" ] || [ "$branch" = "main" ] && continue
    [ -n "$(gh pr list -R "$REPO" --head "$branch" --state open --json number --jq '.[].number' 2>/dev/null)" ] && continue
    # A merged PR wins over a live terminal and over commits a squash merge leaves ahead of main.
    if [ -z "$(gh pr list -R "$REPO" --head "$branch" --state merged --json number --jq '.[].number' 2>/dev/null)" ]; then
      grep -qxF "$path" <<<"$live" && continue
      if [ "$(git rev-list --count "origin/main..$branch" 2>/dev/null || echo 0)" -gt 0 ]; then
        last=$(git log -1 --format=%ct "$branch" 2>/dev/null)
        [ -n "$last" ] && [ $((now - last)) -ge 86400 ] &&
          unshipped="$unshipped ${branch##*/}($(((now - last) / 86400))d)"
        continue
      fi
    fi
    # Why: deleting this branch makes GitHub close the open PRs based on it, so name them.
    based=$(jq -r --arg b "$branch" '[.[]|select(.baseRefName==$b)|"#\(.number)"]|join(",")' <<<"$prs" 2>/dev/null)
    tag=""
    [ -n "$based" ] && tag="(base-de-$based)"
    # Uncommitted work is flagged apart, never treated as safe to delete.
    if [ -n "$(git -C "$path" status --porcelain 2>/dev/null)" ]; then
      stale="$stale ${branch##*/}(sin-commitear)$tag"
      continue
    fi
    stale="$stale ${branch##*/}$tag"
  done < <(git worktree list --porcelain 2>/dev/null |
    awk '/^worktree /{p=$2} /^branch /{sub("refs/heads/","",$2); print p, $2}')

  # Members also run on paired hosts, which `git worktree list` here never sees (ORCA-1658). There
  # only a merged PR with no open one counts, and a host whose list was not read prints `?`.
  local hosts host rows
  hosts=$(orca environment list --json 2>/dev/null |
    jq -er 'if .ok then [.result|objects|.environments[]?|.name|strings]|join("\n") else error end' 2>/dev/null) ||
    stale="$stale hosts:?"
  while read -r host; do
    [ -n "$host" ] || continue
    if ! rows=$(orca worktree list --environment "$host" --json 2>/dev/null |
      jq -er 'if .ok then [.result.worktrees[]|select(.isMainWorktree|not)|.branch|strings|sub("^refs/heads/";"")]|join("\n") else error end' 2>/dev/null); then
      stale="$stale $host:?"
      continue
    fi
    while read -r branch; do
      [ -z "$branch" ] || [ "$branch" = "main" ] && continue
      [ -n "$(gh pr list -R "$REPO" --head "$branch" --state open --json number --jq '.[].number' 2>/dev/null)" ] && continue
      [ -n "$(gh pr list -R "$REPO" --head "$branch" --state merged --json number --jq '.[].number' 2>/dev/null)" ] || continue
      based=$(jq -r --arg b "$branch" '[.[]|select(.baseRefName==$b)|"#\(.number)"]|join(",")' <<<"$prs" 2>/dev/null)
      tag=""
      [ -n "$based" ] && tag="(base-de-$based)"
      stale="$stale $host:${branch##*/}$tag"
    done <<<"$rows"
  done <<<"$hosts"

  # A conflicted PR has no failing check and no passing one, so every bucket above misses it
  # — it reads as "nothing to do" while being unmergeable.
  dirty=$(jq -r '[.[]|select(.mergeStateStatus=="DIRTY")|"#\(.number)"]|join(" ")' <<<"$prs" 2>/dev/null)

  # Why `.ok` and not just the count: a failed call still returns parseable JSON with no
  # work items in it, so counting alone renders an outage as a board with zero items open.
  board=$(orca plane list --project "$PROJECT" --json 2>/dev/null |
    jq -r 'if .ok then ([..|objects|select(.identifier?)]|length|tostring) else empty end' 2>/dev/null)

  # Deriva del board: tickets In Progress cuyo PR ya mergeó. Un merge con `--auto` sólo encola,
  # así que ningún hook lo ve terminar: el barrido mueve a Done el ticket que la línea `Fixes`
  # del PR entregó y nombra el resto (ORCA-471, ORCA-1020).
  # Una sola llamada a `gh` para todos: N consultas por tick chocan el rate limit. Plane se lee sólo
  # para los tickets que se cerrarían.
  local closing merged board_read
  merged=$(gh pr list -R "$REPO" --state merged --limit 60 --json number,title,body,mergeCommit,mergedAt 2>/dev/null) || merged='[]'
  # Why `.ok` aparte de la lista: un board sano sin nada en progreso devuelve la misma
  # lista vacía que una caída, y `?` sobre un board sano enseña a ignorar el contador.
  board_read=$(orca plane list --project "$PROJECT" --state "In Progress" --json 2>/dev/null)
  jq -e '.ok' <<<"$board_read" >/dev/null 2>&1 || board_read=''
  if [ -z "$board_read" ]; then
    closing="board-closed:? | board-drift:?"
  else
    # Why stdin and not --argjson: 60 PR bodies pass 128 KB, the most one argument may hold on Linux.
    closing=$(printf '%s\n' "$board_read" "${merged:-[]}" "${prs:-[]}" "$terminals" |
      jq -s '{inProgress:[.[0]|..|objects|select(.identifier?)|.identifier], merged:.[1], open:.[2], terminals:.[3]}' 2>/dev/null |
      ORCA_CLI_COMMAND="${orca_cli_path:-}" node "$ROOT/config/scripts/merged-ticket-close.mjs" 2>/dev/null)
    [ -n "$closing" ] || closing="board-closed:? | board-drift:?"
  fi

  stale=${stale# } unshipped=${unshipped# }
  echo "SWEEP $(date '+%H:%M') | mergeable:${green:-none} | held:${held:-none} | review:${review:-none} | unverified:${unverified:-none} | red:${red:-none} | pending:${pending:-none} | conflictivos:${dirty:-none} | leftover-worktrees:${stale:-none} | unshipped:${unshipped:-none} | ${closing} | board-open:${board:-?}"
}

if [ "${1:-}" = "--once" ]; then
  # Why: coordination is the lead's; a sweep per member start multiplied its GitHub calls (ORCA-877).
  bash "$(dirname "${BASH_SOURCE[0]}")/lead-session.sh" >/dev/null || exit 0
  jq -n --arg line "$(sweep_line)" '{
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: ("Estado de coordinación al iniciar:\n" + $line +
        "\n\nArma el monitor de barrido con la herramienta Monitor: comando `bash .claude/hooks/coordinator-sweep.sh`, persistent: barre cada 30 minutos y reporta sólo cuando la línea cambia, y cada 6 h aunque no cambie. Al PR que verificaste, actívale `gh pr merge <n> --auto --squash`: GitHub lo integra cuando el check requerido `verify` esté verde. Un PR en review: espera su revisión, sus hallazgos o al dueño; no lo integres. No le pidas el merge al dueño. Retoma lo rojo, abre el PR de lo unshipped y borra worktrees y ramas sobrantes.")
    }
  }'
  exit 0
fi

if [ "${1:-}" = "--tick" ]; then
  sweep_line
  exit 0
fi

# Why the loop's own state file: a monitor armed again must print its first tick, not stay
# silent because an earlier monitor already printed the same line.
if [ "${1:-}" = "--tick-if-changed" ]; then
  print_on_change "$2" "$HEARTBEAT" "$(sweep_line)"
  exit 0
fi

# Why a child per tick instead of calling sweep_line directly: bash parses the script once
# at start, so a long-lived loop keeps running the version it was launched with. Editing
# this file then silently changed nothing until someone restarted the monitor — twice.
state=$(mktemp "${TMPDIR:-/tmp}/orca-sweep.XXXXXX") || exit 1
# Why wait for the tick: on SIGTERM bash runs this trap and exits without waiting for a
# foreground child, so a tick still running wrote the state file back after the rm (ORCA-1744).
tick=
trap '[ -z "$tick" ] || wait "$tick"; rm -f "$state"' EXIT
while true; do
  bash "${BASH_SOURCE[0]}" --tick-if-changed "$state" &
  tick=$!
  wait "$tick"
  tick=
  sleep "$INTERVAL"
done

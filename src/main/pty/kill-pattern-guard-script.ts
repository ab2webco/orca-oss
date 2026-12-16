// The pkill/killall guard (ORCA-1785). It sits first on an Orca PTY's PATH, beside the gh wrapper,
// so it reaches every agent's shell. It asks the next pgrep on PATH what the same arguments match,
// takes one ps snapshot, and refuses when a match is Orca's own process or a pane's terminal wrapper:
//   the PTY host (the first ancestor without a tty above the pane's tty-holding root) and its parent,
//   the tty-holding children of that host (each pane's wrapper, macOS's login -flpq included),
//   and every process of the host's app (its .app bundle, or an Electron install dir on Linux).
// BSD pgrep and pkill skip their own ancestors, so the pane running the command is judged by the
// same rule as the others. A pgrep or ps failure refuses: the safe form, pgrep then kill, still works.

export const KILL_PATTERN_GUARD_TOOLS = ['pkill', 'killall'] as const

// Why no ${...} anywhere: this is a template literal, and every shell expansion here stays $name.
export const POSIX_KILL_PATTERN_GUARD = String.raw`#!/bin/sh
case $0 in
  */killall|killall) tool=killall ;;
  *) tool=pkill ;;
esac
self_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
clean=
set -f
old_ifs=$IFS
IFS=:
for entry in $PATH; do
  [ "$entry" = "$self_dir" ] && continue
  if [ -z "$clean" ]; then clean=$entry; else clean="$clean:$entry"; fi
done
IFS=$old_ifs
set +f
real=$(PATH=$clean command -v "$tool" || true)
if [ -z "$real" ]; then
  echo "Orca's $tool guard could not find $tool on PATH." >&2
  exit 127
fi
pgrep_bin=$(PATH=$clean command -v pgrep || true)
os=$(uname -s 2>/dev/null)

refuse() {
  {
    echo "Orca refused this $tool: $1"
    if [ -n "$2" ]; then printf '%s\n' "$2"; fi
    echo "List what a pattern matches first, then kill only the PIDs that are yours:"
    echo "  pgrep -fl <pattern>"
    echo "  kill <pid>"
  } >&2
  exit 1
}

# pkill's arguments without the options pgrep lacks: a leading -SIGNAL, --signal, Linux's
# -e and -q VALUE, macOS's -I and -q, and -c, which would print a count instead of PIDs.
pkill_matches() {
  n=$#
  i=0
  skip=
  done_opts=
  while [ "$i" -lt "$n" ]; do
    arg=$1
    shift
    i=$((i + 1))
    if [ -n "$skip" ]; then skip=; continue; fi
    if [ -z "$done_opts" ]; then
      case $arg in
        --) done_opts=1 ;;
        --signal|--queue) skip=1; continue ;;
        --signal=*|--queue=*|-e|--echo|-I|-c|--count) continue ;;
        -q) [ "$os" = Linux ] && skip=1; continue ;;
        -[0-9]*|-SIG*|-[A-Z][A-Z0-9]*[A-Z0-9]) [ "$i" -eq 1 ] && continue ;;
      esac
    fi
    set -- "$@" "$arg"
  done
  "$pgrep_bin" "$@"
}

# killall matches names: exactly, or as a pattern with macOS's -m or Linux's -r. Dropping its
# user, age and tty filters can only widen the check.
killall_matches() {
  regex=
  for arg do
    case $arg in -m|-r|--regexp) regex=1 ;; esac
  done
  worst=1
  skip=
  done_opts=
  for arg do
    if [ -n "$skip" ]; then skip=; continue; fi
    if [ -z "$done_opts" ]; then
      case $arg in
        --) done_opts=1; continue ;;
        -s) [ "$os" = Darwin ] || skip=1; continue ;;
        -u|-o|-y|-n|-Z|-c|-t|--signal|--user|--older-than|--younger-than|--ns|--context)
          skip=1; continue ;;
        -*) continue ;;
      esac
    fi
    if [ -n "$regex" ]; then
      "$pgrep_bin" -- "$arg"
    else
      "$pgrep_bin" -x -- "$arg"
    fi
    code=$?
    if [ "$code" -eq 0 ] && [ "$worst" -eq 1 ]; then worst=0; fi
    if [ "$code" -gt 1 ]; then worst=$code; fi
  done
  return "$worst"
}

if [ -z "$pgrep_bin" ]; then
  refuse "pgrep is not on PATH, so Orca cannot check which processes it would signal." ""
fi
if [ "$tool" = killall ]; then
  matches=$(killall_matches "$@")
else
  matches=$(pkill_matches "$@")
fi
code=$?
if [ "$code" -gt 1 ]; then
  refuse "pgrep could not check which processes it would signal (exit $code)." ""
fi
# Why on one line: a newline inside an awk -v value is not portable.
matched=$(printf '%s\n' "$matches" | awk '$1 ~ /^[0-9]+$/ { printf "%s ", $1 }')
[ -z "$matched" ] && exec "$real" "$@"

table=$(ps -A -o pid= -o ppid= -o tty= -o args= 2>/dev/null)
if [ -z "$table" ]; then
  refuse "ps could not list processes, so Orca cannot check which ones it would signal." ""
fi

# The PTY host: walking up from the caller, the first ancestor without a tty above one that has it.
host=$(printf '%s\n' "$table" | awk -v start="$PPID" '
  {
    cmd = $0
    sub(/^[ \t]*[0-9]+[ \t]+[0-9]+[ \t]+[^ \t]+[ \t]*/, "", cmd)
    pp[$1] = $2; tt[$1] = $3; line[$1] = cmd
  }
  END {
    p = start; seen = 0
    for (n = 0; n < 64 && (p in pp) && p > 1; n++) {
      if (tt[p] !~ /^[?-]+$/) seen = 1
      else if (seen) {
        cmd = line[p]; at = index(cmd, ".app/")
        if (substr(cmd, 1, 1) == "/" && at > 0) { print p, pp[p], "app", substr(cmd, 1, at + 4); exit }
        split(cmd, word, " "); dir = word[1]; sub(/[^\/]*$/, "", dir)
        print p, pp[p], "dir", dir
        exit
      }
      p = pp[p]
    }
  }')
root=
host_pid=
host_parent=
if [ -n "$host" ]; then
  read -r host_pid host_parent kind root <<EOF
$host
EOF
  # Why resources.pak: only an Electron install dir counts, never /usr/bin for a relay's node.
  if [ "$kind" = dir ]; then
    case $root in /*) [ -e "$root"resources.pak ] || root= ;; *) root= ;; esac
  fi
fi

protected=$(printf '%s\n' "$table" | awk -v matched="$matched" -v host="$host_pid" \
  -v hostparent="$host_parent" -v root="$root" '
  BEGIN { n = split(matched, list, " "); for (i = 1; i <= n; i++) want[list[i]] = 1 }
  ($1 in want) {
    cmd = $0
    sub(/^[ \t]*[0-9]+[ \t]+[0-9]+[ \t]+[^ \t]+[ \t]*/, "", cmd)
    entry = "  " $1 " " substr(cmd, 1, 110)
    if (host != "" && $2 == host && $3 !~ /^[?-]+$/) { panes++; pane[panes] = entry; next }
    hit = (host != "" && ($1 == host || ($1 == hostparent && hostparent > 1)))
    if (root != "" && index(cmd, root) == 1) hit = 1
    if (hit) { own++; app[own] = entry }
  }
  END {
    if (panes + own == 0) exit
    print "  " (panes + 0) " terminal pane wrapper(s) and " (own + 0) " Orca process(es), among them:"
    for (i = 1; i <= panes && i <= 4; i++) print pane[i]
    for (i = 1; i <= own && i <= 6 - (panes < 4 ? panes : 4); i++) print app[i]
  }')
if [ -n "$protected" ]; then
  refuse "its pattern also matches Orca's own processes or terminal panes, and would close them." "$protected"
fi
exec "$real" "$@"
`

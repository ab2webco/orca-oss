// The pkill/killall guard (ORCA-1785). It sits first on an Orca PTY's PATH, beside the gh wrapper,
// so it reaches every agent's shell. It asks the real matcher what the same arguments hit (pgrep,
// or macOS's killall -s dry run), takes one ps snapshot, and refuses when a hit is Orca's own:
//   the PTY host (the first ancestor without a tty above the pane's tty-holding root, else the
//   nearest ancestor whose executable lies in an Electron app on disk) and its parent,
//   every process of that app (its .app bundle, or an install dir holding resources.pak),
//   and each pane's terminal wrapper: a tty-holding child of the host or of an app process.
// It refuses, too, when it cannot check: the safe form, pgrep then kill, always works. Only
// macOS and Linux are checked; elsewhere (Git Bash) the real tool runs unchanged.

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
os=$(uname -s 2>/dev/null)
case $os in
  Darwin|Linux) ;;
  *) exec "$real" "$@" ;;
esac
pgrep_bin=$(PATH=$clean command -v pgrep || true)
proc_root=/proc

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

# pkill's arguments as pgrep takes them. Dropped: a leading -SIGNAL; on macOS -I and -q, and only
# before the first operand, since BSD getopt reads a later -c or -I as a pattern; on Linux, whose
# getopt reads options anywhere, --signal, -e, -q VALUE and -c, which would print a count.
pkill_matches() {
  n=$#
  i=0
  drop=
  keep=
  done_opts=
  while [ "$i" -lt "$n" ]; do
    arg=$1
    shift
    i=$((i + 1))
    if [ -n "$drop" ]; then drop=; continue; fi
    if [ -n "$keep" ]; then keep=; set -- "$@" "$arg"; continue; fi
    if [ -z "$done_opts" ]; then
      case $arg in
        -[0-9]*|-SIG*|-[A-Z][A-Z0-9]*[A-Z0-9]) [ "$i" -eq 1 ] && continue ;;
      esac
      if [ "$os" = Darwin ]; then
        case $arg in
          --) done_opts=1 ;;
          -I|-q) continue ;;
          -[!-]*[Iq]*) return 3 ;;
          -[FGPUdgtuMNjs]) keep=1 ;;
          -?*) ;;
          *) done_opts=1 ;;
        esac
      else
        case $arg in
          --) done_opts=1 ;;
          --signal|--queue|-q) drop=1; continue ;;
          --signal=*|--queue=*|-e|--echo|-c|--count) continue ;;
          -[!-]*[ceq]*) return 3 ;;
        esac
      fi
    fi
    set -- "$@" "$arg"
  done
  "$pgrep_bin" "$@"
}

# killall matches literal names. macOS's own dry run (-s) lists what it would signal; on Linux each
# name becomes an exact pgrep on its first 15 characters, the length of a process name there, a
# pattern with -r, or, given a path, the processes running that file. Dropping the user, age and
# tty filters can only widen the check.
killall_matches() {
  if [ "$os" = Darwin ]; then
    "$real" -s "$@" 2>/dev/null | awk '$1 == "kill" { print $NF }'
    return 0
  fi
  regex=
  for arg do
    case $arg in -r|--regexp) regex=1 ;; esac
  done
  worst=1
  skip=
  done_opts=
  for arg do
    if [ -n "$skip" ]; then skip=; continue; fi
    if [ -z "$done_opts" ]; then
      case $arg in
        --) done_opts=1; continue ;;
        -s|-u|-o|-y|-n|-Z|--signal|--user|--older-than|--younger-than|--ns|--context)
          skip=1; continue ;;
        -*) continue ;;
      esac
    fi
    if [ -n "$regex" ]; then
      "$pgrep_bin" -- "$arg"
    elif case $arg in */*) true ;; *) false ;; esac; then
      # psmisc killall reads a name with a slash as an executable: it signals what runs that file.
      code=1
      for exe in "$proc_root"/[0-9]*/exe; do
        if [ "$exe" -ef "$arg" ]; then
          printf '%s\n' "$exe" | awk -F/ '{ print $(NF - 1) }'
          code=0
        fi
      done
      (exit "$code")
    else
      name=$(printf '%s\n' "$arg" | awk '{ s = substr($0, 1, 15); gsub(/[][\\.^$*+?(){}|]/, "\\\\&", s); print s }')
      "$pgrep_bin" -x -- "$name"
    fi
    code=$?
    if [ "$code" -eq 0 ] && [ "$worst" -eq 1 ]; then worst=0; fi
    if [ "$code" -gt 1 ]; then worst=$code; fi
  done
  return "$worst"
}

if [ "$tool" = killall ]; then
  matches=$(killall_matches "$@")
else
  [ -n "$pgrep_bin" ] || refuse "pgrep is not on PATH, so Orca cannot check what it would signal." ""
  matches=$(pkill_matches "$@")
fi
code=$?
if [ "$code" -eq 3 ]; then
  refuse "Orca cannot check combined options that pgrep lacks; write each option on its own." ""
fi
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

# The caller's ancestors, nearest first: pid, ppid, whether it holds a tty, and the app root its
# command line points at (through .app/, or its executable's dir, which counts with resources.pak).
ancestors=$(printf '%s\n' "$table" | awk -v start="$PPID" '
  {
    cmd = $0
    sub(/^[ \t]*[0-9]+[ \t]+[0-9]+[ \t]+[^ \t]+[ \t]*/, "", cmd)
    pp[$1] = $2; tt[$1] = $3; line[$1] = cmd
  }
  END {
    p = start
    for (n = 0; n < 64 && (p in pp) && p > 1; n++) {
      cmd = line[p]; kind = "none"; root = "-"; at = index(cmd, ".app/")
      if (substr(cmd, 1, 1) == "/" && at > 0) { kind = "app"; root = substr(cmd, 1, at + 4) }
      else if (substr(cmd, 1, 1) == "/") { split(cmd, word, " "); kind = "dir"; root = word[1]; sub(/[^\/]*$/, "", root) }
      print p, pp[p], (tt[p] ~ /^[?-]+$/ ? 0 : 1), kind, root
      p = pp[p]
    }
  }')
seen=
host_pid=
host_parent=
root=
while read -r pid ppid has_tty kind dir; do
  [ -n "$pid" ] || continue
  if [ "$has_tty" = 1 ]; then seen=1; continue; fi
  app=
  # Why on disk: a caller's own command line may name Orca.app, and must not make it the host.
  case $kind in
    app) if [ -d "$dir"Contents/Frameworks/"Electron Framework.framework" ]; then app=$dir; fi ;;
    dir) if [ -e "$dir"resources.pak ]; then app=$dir; fi ;;
  esac
  if [ -n "$seen" ] || [ -n "$app" ]; then
    host_pid=$pid
    host_parent=$ppid
    root=$app
    break
  fi
done <<EOF
$ancestors
EOF
if [ -z "$host_pid" ]; then
  refuse "Orca cannot find the terminal this runs in, so it cannot check what the pattern matches." ""
fi

protected=$(printf '%s\n' "$table" | awk -v matched="$matched" -v host="$host_pid" \
  -v hostparent="$host_parent" -v root="$root" '
  BEGIN { n = split(matched, list, " "); for (i = 1; i <= n; i++) want[list[i]] = 1 }
  {
    cmd = $0
    sub(/^[ \t]*[0-9]+[ \t]+[0-9]+[ \t]+[^ \t]+[ \t]*/, "", cmd)
    pp[$1] = $2; tt[$1] = $3; line[$1] = cmd; rows++; order[rows] = $1
  }
  END {
    for (r = 1; r <= rows; r++) {
      p = order[r]
      if (!(p in want)) continue
      entry = "  " p " " substr(line[p], 1, 110)
      parent = pp[p]
      own_parent = parent == host || (root != "" && (parent in line) && index(line[parent], root) == 1)
      if (tt[p] !~ /^[?-]+$/ && own_parent) { panes++; pane[panes] = entry; continue }
      hit = p == host || (p == hostparent && hostparent > 1) || (root != "" && index(line[p], root) == 1)
      if (hit) { own++; app[own] = entry }
    }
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

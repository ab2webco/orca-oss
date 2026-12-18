import { TUI_AGENT_CONFIG, getTuiAgentDetectCommands } from '../../shared/tui-agent-config'
import { getFirstCommandToken } from '../../shared/command-token-scanner'
import type { TuiAgent } from '../../shared/tui-agent'

// Why not claude-agent-teams: its names are the orca CLI itself; the claude it runs counts as claude.
const NOT_AN_AGENT_CLI: readonly TuiAgent[] = ['claude-agent-teams']

/** Every agent CLI's process name Orca recognizes, as the kill guard compares a command's first word. */
export function killGuardAgentProcessNames(): string[] {
  const names = new Set<string>()
  for (const [agent, config] of Object.entries(TUI_AGENT_CONFIG) as [
    TuiAgent,
    (typeof TUI_AGENT_CONFIG)[TuiAgent]
  ][]) {
    if (NOT_AN_AGENT_CLI.includes(agent)) {
      continue
    }
    for (const candidate of [
      config.expectedProcess,
      ...getTuiAgentDetectCommands(config),
      getFirstCommandToken(config.launchCmd)
    ]) {
      const name = (candidate ?? '').split(/[\\/]/).pop()?.toLowerCase() ?? ''
      // Why this charset: the list lands inside a single-quoted shell word.
      if (/^[a-z0-9][a-z0-9._-]*$/.test(name)) {
        names.add(name)
      }
    }
  }
  return [...names].sort()
}

// The kill guard's verdict over its ps table: which matched PIDs are Orca's own. Protected are
//   a pane's terminal wrapper (a tty-holding child of the host or of an app process), and on macOS
//   the shell login runs under it, since ending that shell closes the pane too;
//   the PTY host, its parent and every process of Orca's app;
//   an agent CLI anywhere under Orca, unless it runs under the caller's own agent (its own probe).
// Why no single quote anywhere: this program is one single-quoted shell word.
export const KILL_GUARD_PROTECTED_AWK = String.raw`
  function own(q) { return q == host || (root != "" && (q in line) && index(line[q], root) == 1) }
  function word(token) { sub(/^.*\//, "", token); sub(/^-/, "", token); return tolower(token) }
  function first(cmd,   w) { split(cmd, w, " "); return word(w[1]) }
  function agent(cmd,   w, n, i, name) {
    n = split(cmd, w, " ")
    name = word(w[1])
    if (name ~ /^(node|nodejs|bun|deno|python[0-9.]*)$/) {
      name = ""
      for (i = 2; i <= n; i++) if (substr(w[i], 1, 1) != "-") { name = word(w[i]); break }
      sub(/\.(js|mjs|cjs|py)$/, "", name)
    }
    return (name in agents) || name ~ /^(codex|grok)-/
  }
  function under(p, top,   q, n) {
    for (q = pp[p]; n < 64 && (q in pp) && q > 1; n++) {
      if (q == top || (top == "orca" && own(q))) return 1
      q = pp[q]
    }
    return 0
  }
  BEGIN {
    n = split(matched, list, " "); for (i = 1; i <= n; i++) want[list[i]] = 1
    n = split(agentnames, list, " "); for (i = 1; i <= n; i++) agents[list[i]] = 1
  }
  {
    cmd = $0
    sub(/^[ \t]*[0-9]+[ \t]+[0-9]+[ \t]+[^ \t]+[ \t]*/, "", cmd)
    pp[$1] = $2; tt[$1] = $3; line[$1] = cmd; rows++; order[rows] = $1
  }
  END {
    mine = ""
    for (q = caller; d < 64 && (q in pp) && q > 1; d++) { if (agent(line[q])) { mine = q; break }; q = pp[q] }
    for (r = 1; r <= rows; r++) {
      p = order[r]
      if (!(p in want)) continue
      entry = "  " p " " substr(line[p], 1, 110)
      parent = pp[p]
      tty = tt[p] !~ /^[?-]+$/
      shell = tty && (parent in line) && tt[parent] == tt[p] && own(pp[parent]) && first(line[parent]) == "login"
      if ((tty && own(parent)) || shell) { panes++; pane[panes] = entry; continue }
      if (p == host || (p == hostparent && hostparent > 1) || (root != "" && index(line[p], root) == 1)) {
        apps++; app[apps] = entry; continue
      }
      if (agent(line[p]) && under(p, "orca") && !(mine != "" && under(p, mine))) { agentn++; agentl[agentn] = entry }
    }
    if (panes + apps + agentn == 0) exit
    print "  " (panes + 0) " terminal pane wrapper(s) and " (apps + 0) " Orca process(es)" \
      (agentn > 0 ? ", plus " agentn " agent session(s) Orca runs" : "") ", among them:"
    shown = 0
    for (i = 1; i <= panes && shown < 4; i++) { print pane[i]; shown++ }
    for (i = 1; i <= agentn && shown < 5; i++) { print agentl[i]; shown++ }
    for (i = 1; i <= apps && shown < 6; i++) { print app[i]; shown++ }
  }
`

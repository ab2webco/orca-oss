import { POSIX_HOOK_STDIN_READER } from '../agent-hooks/hook-stdin-contract'
import {
  AUTOCOMPACT_BUFFER,
  MIN_CONFIGURED_WINDOW,
  NATIVE_CEILING,
  NATIVE_MODEL_WINDOW,
  ONE_MILLION_MODEL,
  OUTPUT_RESERVE,
  POSIX_MANAGED_SETTINGS,
  SHORT_TTL_LOGIN_ENV,
  TAIL_BYTES,
  TTL_1H,
  TTL_5M
} from './precompact-gate-bands'

// The settings files the gate reads, highest precedence first, as ORCA_GATE_SETTINGS_1..4.
const SETTINGS_SLOTS = 4

// Why a scanner and not a pattern: only keys at the right depth count, and the settings file may
// hold the same key names inside hooks, env strings or plugin configs.
const JSON_SCANNER = String.raw`
function jstr(s, i,   c, out) {
  out = ""; i++
  while (i <= SLEN) {
    c = substr(s, i, 1)
    if (c == "\\") { out = out substr(s, i, 2); i += 2; continue }
    if (c == "\"") { JEND = i + 1; return out }
    out = out c; i++
  }
  JEND = -1; return ""
}
function jval(d, v) {
  if (d == 1 && JT[1] == "{" && JK[1] == "autoCompactWindow") TOP = v
  else if (d == 3 && JT[1] == "{" && JT[2] == "{" && JT[3] == "{" && JK[1] == "modelSettings" && JK[3] == "autoCompactWindow") { MSN++; MSK[MSN] = JK[2]; MSV[MSN] = v }
}
function jscan(s,   i, j, c, d, v) {
  SLEN = length(s); d = 0; i = 1; TOP = ""; MSN = 0
  while (i <= SLEN) {
    c = substr(s, i, 1)
    if (c == " " || c == "\t" || c == "\r" || c == "\n") { i++; continue }
    if (c == "{" || c == "[") { d++; JT[d] = c; JE[d] = c == "{"; JK[d] = ""; i++; continue }
    if (c == "}" || c == "]") { if (d == 0) return 0; d--; i++; continue }
    if (c == ",") { if (d > 0 && JT[d] == "{") JE[d] = 1; i++; continue }
    if (c == ":") { if (d == 0) return 0; JE[d] = 0; i++; continue }
    if (c == "\"") {
      v = jstr(s, i); if (JEND < 0) return 0; i = JEND
      if (d > 0 && JT[d] == "{" && JE[d]) JK[d] = v; else jval(d, "s:" v)
      continue
    }
    j = i; while (j <= SLEN && index(",}] \t\r\n", substr(s, j, 1)) == 0) j++
    if (j == i) return 0
    jval(d, "n:" substr(s, i, j - i)); i = j
  }
  return d == 0
}`

// Why these spellings: a settings key names the canonical model and also matches its dated,
// [1m], Bedrock and Vertex spellings, as Claude Code 2.1.347 documents for modelSettings.
const WINDOW_RESOLVER = String.raw`
function keymatch(key, name,   p, before, after) {
  sub(/\[1m\]$/, "", key); sub(/\[1m\]$/, "", name)
  if (key == "") return 0
  p = index(name, key); if (p == 0) return 0
  before = p == 1 ? "" : substr(name, p - 1, 1); after = substr(name, p + length(key))
  if (before != "" && before != ".") return 0
  return after == "" || after ~ /^(-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]|-v[0-9]|@|:)/
}
function usable(v,   n) {
  if (v == "auto") return 0
  if (v !~ /^[0-9]+$/) return -1
  # Why n: gawk and mawk compare a substr() result with a number as text.
  n = v + 0
  if (n < ${MIN_CONFIGURED_WINDOW}) return -1
  return n > ${NATIVE_MODEL_WINDOW} ? 0 : n
}
function setwin(v) { return v == "s:auto" ? 0 : substr(v, 1, 2) == "n:" ? usable(substr(v, 3)) : -1 }
function envwin(v) {
  if (v ~ /^[0-9]+[kK]$/) v = substr(v, 1, length(v) - 1) * 1000
  return usable(v)
}
# Why -1 without a numeric source: Claude Code may then take its window from the account, an
# experiment or the model default, which the gate cannot read, so it never holds there.
function window(name,   v, f, i, path, s, line, r) {
  v = ENVIRON["CLAUDE_CODE_AUTO_COMPACT_WINDOW"]
  if (v != "" && (v = envwin(v)) >= 0) return v ? v : -1
  for (f = 1; f <= ${SETTINGS_SLOTS}; f++) {
    path = ENVIRON["ORCA_GATE_SETTINGS_" f]; if (path == "") continue
    s = ""; while ((r = (getline line < path)) > 0) s = s line "\n"
    close(path)
    if (r < 0 || s ~ /^[ \t\r\n]*$/) continue
    if (!jscan(s)) return -1
    for (i = 1; i <= MSN; i++) if (keymatch(MSK[i], name) && (v = setwin(MSV[i])) >= 0) return v ? v : -1
    if (TOP != "" && (v = setwin(TOP)) >= 0) return v ? v : -1
  }
  return -1
}`

const POSIX_AWK = String.raw`
function lastat(s, k,   i, j) { j = 0; while ((i = index(substr(s, j + 1), k)) > 0) j += i; return j }
function num(s, k,   i, t) { i = index(s, "\"" k "\":"); if (i == 0) return 0; t = substr(s, i + length(k) + 3); return match(t, /^[0-9]+/) ? substr(t, 1, RLENGTH) + 0 : 0 }
function epoch(t,   y, m, era, yoe, doy) {
  if (t !~ /^[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]/) return -1
  y = substr(t, 1, 4) + 0; m = substr(t, 6, 2) + 0; if (m <= 2) y--
  era = int(y / 400); yoe = y - era * 400
  doy = int((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + substr(t, 9, 2) - 1
  return (era * 146097 + yoe * 365 + int(yoe / 4) - int(yoe / 100) + doy - 719468) * 86400 + substr(t, 12, 2) * 3600 + substr(t, 15, 2) * 60 + substr(t, 18, 2)
}
${JSON_SCANNER}
${WINDOW_RESOLVER}
index($0, "\"type\":\"assistant\"") && !index($0, "\"isSidechain\":true") {
  u = lastat($0, "\"usage\":{"); m = index($0, "\"model\":\"")
  if (u == 0 || m == 0) next
  name = substr($0, m + 9); name = substr(name, 1, index(name, "\"") - 1)
  if (name == "<synthetic>") next
  usage = substr($0, u); s = lastat($0, "\"timestamp\":\"")
  model = name; stamp = s ? substr($0, s + 13, 19) : ""
  ctx = num(usage, "input_tokens") + num(usage, "cache_read_input_tokens") + num(usage, "cache_creation_input_tokens") + num(usage, "output_tokens")
  e1h = num(usage, "ephemeral_1h_input_tokens"); e5m = num(usage, "ephemeral_5m_input_tokens")
}
END {
  if (model == "" || model !~ /${ONE_MILLION_MODEL}/) exit
  w = window(model); if (w < 0) exit
  due = w - ${OUTPUT_RESERVE + AUTOCOMPACT_BUFFER}; ceiling = w - ${OUTPUT_RESERVE}
  if (ceiling > ${NATIVE_CEILING}) ceiling = ${NATIVE_CEILING}
  if (ctx >= ceiling) exit
  if (ctx < due) { print "hold"; exit }
  then_ = epoch(stamp); now_ = epoch(now)
  if (then_ < 0 || now_ < 0) exit
  life = e1h > 0 ? ${TTL_1H} : e5m > 0 ? ${TTL_5M} : ttl
  if (now_ - then_ >= life) print "hold"
}`

const jsonField = (key: string): string =>
  `$(printf '%s' "$payload" | sed -n 's/.*"${key}"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p')`

export function posixGateScript(): string {
  const [macManaged, linuxManaged] = POSIX_MANAGED_SETTINGS
  return [
    '#!/bin/sh',
    `payload=$(${POSIX_HOOK_STDIN_READER})`,
    // Why: Orca manages compaction in its own panes only; elsewhere Claude Code decides alone.
    'if [ -z "$payload" ] || [ -z "$ORCA_PANE_KEY" ]; then exit 0; fi',
    // Why: the person moved Claude Code's own compaction point, so its ask is never early.
    'if [ -n "$CLAUDE_AUTOCOMPACT_PCT_OVERRIDE" ]; then exit 0; fi',
    `transcript=${jsonField('transcript_path')}`,
    'if [ -z "$transcript" ] || [ ! -r "$transcript" ]; then exit 0; fi',
    `cwd=${jsonField('cwd')}`,
    `managed='${linuxManaged}'`,
    `if [ -r '${macManaged}' ]; then managed='${macManaged}'; fi`,
    'project_local=; project=',
    'if [ -n "$cwd" ]; then project_local="$cwd/.claude/settings.local.json"; project="$cwd/.claude/settings.json"; fi',
    'user="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json"',
    'on() { [ -n "$1" ] && [ "$1" != 0 ]; }',
    `ttl=${TTL_1H}`,
    `if ${SHORT_TTL_LOGIN_ENV.map((key) => `on "$${key}"`).join(' || ')}; then ttl=${TTL_5M}; fi`,
    `if on "$FORCE_PROMPT_CACHING_5M"; then ttl=${TTL_5M}`,
    `elif [ "$CLAUDE_CODE_PROMPT_CACHE_TTL" = 5m ]; then ttl=${TTL_5M}`,
    `elif [ "$CLAUDE_CODE_PROMPT_CACHE_TTL" = 1h ]; then ttl=${TTL_1H}`,
    `elif on "$ENABLE_PROMPT_CACHING_1H"; then ttl=${TTL_1H}; fi`,
    'now=$(date -u +%Y-%m-%dT%H:%M:%S 2>/dev/null)',
    `decision=$(tail -c ${TAIL_BYTES} "$transcript" 2>/dev/null | ORCA_GATE_SETTINGS_1="$managed" ORCA_GATE_SETTINGS_2="$project_local" ORCA_GATE_SETTINGS_3="$project" ORCA_GATE_SETTINGS_4="$user" awk -v now="$now" -v ttl="$ttl" '${POSIX_AWK}' 2>/dev/null)`,
    'if [ "$decision" = hold ]; then exit 2; fi',
    'exit 0',
    ''
  ].join('\n')
}

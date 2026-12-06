import { POSIX_HOOK_STDIN_READER } from '../agent-hooks/hook-stdin-contract'

// The PreCompact gate (ORCA-1030): Claude Code 2.1.325 asks it before each automatic compaction
// and skips that compaction on exit 2, quietly, without tripping its failure breaker.
//   context < due                    → hold
//   due ≤ context < ceiling          → allow only while the prompt cache is warm
//   context ≥ ceiling, unknown model → allow
// Any read or parse failure allows, so the gate can only ever delay a compaction.

// Why: Claude Code's effective window keeps min(max output, 20k) of the model's window back.
const OUTPUT_RESERVE = 20_000
// Why: the summary request's own prompt plus its up to 20k summary output.
const SUMMARY_ROOM = 30_000
// Why: one large turn (a big tool result) may land after the last hold.
const LARGE_TURN = 100_000
const MODEL_WINDOW = 1_000_000
export const PRECOMPACT_GATE_CEILING = MODEL_WINDOW - OUTPUT_RESERVE - SUMMARY_ROOM - LARGE_TURN
export const PRECOMPACT_GATE_DUE = Math.round(PRECOMPACT_GATE_CEILING * 0.75)
// Why: the models Claude Code 2.1.325 gives a native 1M window; any other model is unknown and allowed.
const ONE_MILLION_MODEL = '^claude-(opus-4-[78]|opus-5|sonnet-5|haiku-5-5|fable-5|mythos-5)'
const TAIL_BYTES = 256 * 1024
const TTL_5M = 5 * 60
const TTL_1H = 60 * 60
// Why: the login decides the TTL a write gets before one names it. The spec pins this to
// steward-cache's cacheEnvOf, which the CLI project cannot import (its rootDir is src).
const SHORT_TTL_LOGIN_ENV = [
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS',
  'ANTHROPIC_API_KEY'
]

const POSIX_AWK = `
function lastat(s, k,   i, j) { j = 0; while ((i = index(substr(s, j + 1), k)) > 0) j += i; return j }
function num(s, k,   i, t) { i = index(s, "\\"" k "\\":"); if (i == 0) return 0; t = substr(s, i + length(k) + 3); return match(t, /^[0-9]+/) ? substr(t, 1, RLENGTH) + 0 : 0 }
function epoch(t,   y, m, era, yoe, doy) {
  if (t !~ /^[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]/) return -1
  y = substr(t, 1, 4) + 0; m = substr(t, 6, 2) + 0; if (m <= 2) y--
  era = int(y / 400); yoe = y - era * 400
  doy = int((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + substr(t, 9, 2) - 1
  return (era * 146097 + yoe * 365 + int(yoe / 4) - int(yoe / 100) + doy - 719468) * 86400 + substr(t, 12, 2) * 3600 + substr(t, 15, 2) * 60 + substr(t, 18, 2)
}
index($0, "\\"type\\":\\"assistant\\"") && !index($0, "\\"isSidechain\\":true") {
  u = lastat($0, "\\"usage\\":{"); m = index($0, "\\"model\\":\\"")
  if (u == 0 || m == 0) next
  name = substr($0, m + 9); name = substr(name, 1, index(name, "\\"") - 1)
  if (name == "<synthetic>") next
  usage = substr($0, u); s = lastat($0, "\\"timestamp\\":\\"")
  model = name; stamp = s ? substr($0, s + 13, 19) : ""
  ctx = num(usage, "input_tokens") + num(usage, "cache_read_input_tokens") + num(usage, "cache_creation_input_tokens") + num(usage, "output_tokens")
  e1h = num(usage, "ephemeral_1h_input_tokens"); e5m = num(usage, "ephemeral_5m_input_tokens")
}
END {
  if (model == "" || model !~ /${ONE_MILLION_MODEL}/ || ctx >= ${PRECOMPACT_GATE_CEILING}) exit
  if (ctx < ${PRECOMPACT_GATE_DUE}) { print "hold"; exit }
  then_ = epoch(stamp); now_ = epoch(now)
  if (then_ < 0 || now_ < 0) exit
  life = e1h > 0 ? ${TTL_1H} : e5m > 0 ? ${TTL_5M} : ttl
  if (now_ - then_ >= life) print "hold"
}`

function posixGateScript(): string {
  return [
    '#!/bin/sh',
    `payload=$(${POSIX_HOOK_STDIN_READER})`,
    // Why: Orca manages compaction in its own panes only; elsewhere Claude Code decides alone.
    'if [ -z "$ORCA_PANE_KEY" ] || [ -z "$payload" ]; then exit 0; fi',
    `transcript=$(printf '%s' "$payload" | sed -n 's/.*"transcript_path"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p')`,
    'if [ -z "$transcript" ] || [ ! -r "$transcript" ]; then exit 0; fi',
    'on() { [ -n "$1" ] && [ "$1" != 0 ]; }',
    `ttl=${TTL_1H}`,
    `if ${SHORT_TTL_LOGIN_ENV.map((key) => `on "$${key}"`).join(' || ')}; then ttl=${TTL_5M}; fi`,
    `if on "$FORCE_PROMPT_CACHING_5M"; then ttl=${TTL_5M}`,
    `elif [ "$CLAUDE_CODE_PROMPT_CACHE_TTL" = 5m ]; then ttl=${TTL_5M}`,
    `elif [ "$CLAUDE_CODE_PROMPT_CACHE_TTL" = 1h ]; then ttl=${TTL_1H}`,
    `elif on "$ENABLE_PROMPT_CACHING_1H"; then ttl=${TTL_1H}; fi`,
    'now=$(date -u +%Y-%m-%dT%H:%M:%S 2>/dev/null)',
    `decision=$(tail -c ${TAIL_BYTES} "$transcript" 2>/dev/null | awk -v now="$now" -v ttl="$ttl" '${POSIX_AWK}' 2>/dev/null)`,
    'if [ "$decision" = hold ]; then exit 2; fi',
    'exit 0',
    ''
  ].join('\n')
}

const POWERSHELL_GATE = `
$ErrorActionPreference = 'Stop'
function On($v) { return [bool]$v -and $v -ne '0' }
try {
  $hook = [Console]::In.ReadToEnd() | ConvertFrom-Json
  $path = [string]$hook.transcript_path
  if (-not $path -or -not (Test-Path -LiteralPath $path -PathType Leaf)) { exit 0 }
  $ttl = ${TTL_1H}
  if (${SHORT_TTL_LOGIN_ENV.map((key) => `(On $env:${key})`).join(' -or ')}) { $ttl = ${TTL_5M} }
  if (On $env:FORCE_PROMPT_CACHING_5M) { $ttl = ${TTL_5M} }
  elseif ($env:CLAUDE_CODE_PROMPT_CACHE_TTL -eq '5m') { $ttl = ${TTL_5M} }
  elseif ($env:CLAUDE_CODE_PROMPT_CACHE_TTL -eq '1h') { $ttl = ${TTL_1H} }
  elseif (On $env:ENABLE_PROMPT_CACHING_1H) { $ttl = ${TTL_1H} }
  $stream = [IO.File]::Open($path, 'Open', 'Read', 'ReadWrite')
  try {
    $size = [int][Math]::Min($stream.Length, ${TAIL_BYTES})
    [void]$stream.Seek(-$size, 'End')
    $bytes = New-Object byte[] $size
    $read = 0
    while ($read -lt $size) { $n = $stream.Read($bytes, $read, $size - $read); if ($n -le 0) { break }; $read += $n }
  } finally { $stream.Dispose() }
  $lines = [Text.Encoding]::UTF8.GetString($bytes, 0, $read) -split "\`n"
  for ($i = $lines.Length - 1; $i -ge 0; $i--) {
    if (-not $lines[$i].Contains('"type":"assistant"')) { continue }
    try { $entry = $lines[$i] | ConvertFrom-Json } catch { continue }
    $usage = $entry.message.usage
    $model = [string]$entry.message.model
    if ($entry.isSidechain -or -not $usage -or $model -eq '<synthetic>') { continue }
    if ($model -notmatch '${ONE_MILLION_MODEL}') { exit 0 }
    $ctx = [double]$usage.input_tokens + [double]$usage.cache_read_input_tokens + [double]$usage.cache_creation_input_tokens + [double]$usage.output_tokens
    if ($ctx -ge ${PRECOMPACT_GATE_CEILING}) { exit 0 }
    if ($ctx -lt ${PRECOMPACT_GATE_DUE}) { exit 2 }
    if ([double]$usage.cache_creation.ephemeral_1h_input_tokens -gt 0) { $ttl = ${TTL_1H} }
    elseif ([double]$usage.cache_creation.ephemeral_5m_input_tokens -gt 0) { $ttl = ${TTL_5M} }
    $stamp = $entry.timestamp
    if ($stamp -isnot [datetime]) { $stamp = [datetime]::Parse([string]$stamp, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]'AdjustToUniversal,AssumeUniversal') }
    if (([datetime]::UtcNow - $stamp.ToUniversalTime()).TotalSeconds -ge $ttl) { exit 2 }
    exit 0
  }
  exit 0
} catch { exit 0 }
`

function windowsGateScript(): string {
  const encoded = Buffer.from(POWERSHELL_GATE, 'utf16le').toString('base64')
  return [
    '@echo off',
    // Why (#11549): outside an Orca pane the caller may abandon stdin, so exit before reading it.
    'if "%ORCA_PANE_KEY%"=="" exit /b 0',
    `"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ${encoded}`,
    'if errorlevel 3 exit /b 0',
    'if errorlevel 2 exit /b 2',
    'exit /b 0',
    ''
  ].join('\r\n')
}

/** `local` picks the current OS shape; `posix` forces the .sh body for SSH and WSL remotes. */
export function getPreCompactGateScript(target: 'local' | 'posix' = 'local'): string {
  return target === 'local' && process.platform === 'win32'
    ? windowsGateScript()
    : posixGateScript()
}

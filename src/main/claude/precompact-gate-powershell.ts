import {
  AUTOCOMPACT_BUFFER,
  MIN_CONFIGURED_WINDOW,
  NATIVE_CEILING,
  NATIVE_MODEL_WINDOW,
  ONE_MILLION_MODEL,
  OUTPUT_RESERVE,
  SHORT_TTL_LOGIN_ENV,
  TAIL_BYTES,
  TTL_1H,
  TTL_5M,
  WINDOWS_MANAGED_SETTINGS
} from './precompact-gate-bands'

// Why String.raw: the regexes keep their backslashes; [char]10 stands in for PowerShell's newline.
// The window resolution mirrors the POSIX resolver in precompact-gate-posix.ts.
const POWERSHELL_GATE = String.raw`
$ErrorActionPreference = 'Stop'
function On($v) { return [bool]$v -and $v -ne '0' }
function Usable($n) {
  if ($n -ne [Math]::Floor($n) -or $n -lt ${MIN_CONFIGURED_WINDOW}) { return -1 }
  if ($n -gt ${NATIVE_MODEL_WINDOW}) { return 0 }
  return $n
}
function WinOf($v, [bool]$fromEnv) {
  if ($v -is [string]) {
    if ($v -eq 'auto') { return 0 }
    if (-not $fromEnv -or $v -notmatch '^(\d+)([kK]?)$') { return -1 }
    $n = [double]$Matches[1]
    if ($Matches[2]) { $n = $n * 1000 }
    return Usable $n
  }
  if ($v -is [int] -or $v -is [long] -or $v -is [decimal] -or $v -is [double]) { return Usable ([double]$v) }
  return -1
}
# Why -1 for auto, past the model or no source: the window is then not one the gate can read.
function Full($w) { if ($w -eq 0) { return -1 }; return $w }
function KeyMatch($key, $name) {
  $key = $key -replace '\[1m\]$', ''
  $name = $name -replace '\[1m\]$', ''
  if (-not $key) { return $false }
  return $name -match ('(^|\.)' + [regex]::Escape($key) + '(-\d{8}|-v\d|@|:|$)')
}
function Window($name, $cwd) {
  if ($env:CLAUDE_CODE_AUTO_COMPACT_WINDOW) {
    $w = WinOf $env:CLAUDE_CODE_AUTO_COMPACT_WINDOW $true
    if ($w -ge 0) { return Full $w }
  }
  $files = @('${WINDOWS_MANAGED_SETTINGS}')
  if ($cwd) {
    $project = Join-Path $cwd '.claude'
    $files += (Join-Path $project 'settings.local.json'), (Join-Path $project 'settings.json')
  }
  $userDir = if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } elseif ($env:USERPROFILE) { Join-Path $env:USERPROFILE '.claude' } else { $null }
  if ($userDir) { $files += (Join-Path $userDir 'settings.json') }
  foreach ($file in $files) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { continue }
    $text = [IO.File]::ReadAllText($file)
    if (-not $text.Trim()) { continue }
    $settings = $text | ConvertFrom-Json
    if ($settings.modelSettings -is [Management.Automation.PSCustomObject]) {
      foreach ($entry in $settings.modelSettings.PSObject.Properties) {
        if (-not (KeyMatch $entry.Name $name) -or $entry.Value -isnot [Management.Automation.PSCustomObject]) { continue }
        $w = WinOf $entry.Value.autoCompactWindow $false
        if ($w -ge 0) { return Full $w }
      }
    }
    $w = WinOf $settings.autoCompactWindow $false
    if ($w -ge 0) { return Full $w }
  }
  return -1
}
try {
  $hook = [Console]::In.ReadToEnd() | ConvertFrom-Json
  if ($env:CLAUDE_AUTOCOMPACT_PCT_OVERRIDE) { exit 0 }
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
  $lines = [Text.Encoding]::UTF8.GetString($bytes, 0, $read) -split [char]10
  for ($i = $lines.Length - 1; $i -ge 0; $i--) {
    if (-not $lines[$i].Contains('"type":"assistant"')) { continue }
    try { $entry = $lines[$i] | ConvertFrom-Json } catch { continue }
    $usage = $entry.message.usage
    $model = [string]$entry.message.model
    if ($entry.isSidechain -or -not $usage -or $model -eq '<synthetic>') { continue }
    if ($model -notmatch '${ONE_MILLION_MODEL}') { exit 0 }
    $w = Window $model ([string]$hook.cwd)
    if ($w -lt 0) { exit 0 }
    $due = $w - ${OUTPUT_RESERVE + AUTOCOMPACT_BUFFER}
    $ceiling = [Math]::Min($w - ${OUTPUT_RESERVE}, ${NATIVE_CEILING})
    $ctx = [double]$usage.input_tokens + [double]$usage.cache_read_input_tokens + [double]$usage.cache_creation_input_tokens + [double]$usage.output_tokens
    if ($ctx -ge $ceiling) { exit 0 }
    if ($ctx -lt $due) { exit 2 }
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

export function windowsGateScript(): string {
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

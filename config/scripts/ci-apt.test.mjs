import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const script = resolve(import.meta.dirname, 'ci-apt.sh')
const MICROSOFT_AND_PPA = [
  'deb [arch=amd64,armhf,arm64] https://packages.microsoft.com/ubuntu/24.04/prod noble main',
  'deb https://ppa.launchpadcontent.net/fish-shell/release-4/ubuntu noble main',
  ''
].join('\n')
const MIXED_DEB822 = [
  'Types: deb',
  'URIs: https://packages.microsoft.com/repos/azure-cli/',
  'Suites: noble',
  'Components: main',
  'Enabled: yes',
  '',
  'Types: deb',
  'URIs: http://archive.ubuntu.com/ubuntu/',
  'Suites: noble',
  'Components: main universe',
  ''
].join('\n')

function runApt(
  result,
  args = ['install', '-y', 'build-essential', 'python3'],
  timeoutOverride = '',
  installed = '',
  ubuntuCodename = '',
  sources = {}
) {
  const dir = mkdtempSync(join(tmpdir(), 'orca-ci-apt-'))
  const makeCommand = (name, body) =>
    writeFileSync(join(dir, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 })
  makeCommand('sudo', 'exec "$@"')
  makeCommand('timeout', 'echo "$*" >> "$CI_APT_TIMEOUT_LOG"; shift 3; exec "$@"')
  makeCommand('sleep', 'exit 0')
  makeCommand(
    'dpkg-query',
    `for installed in $CI_APT_INSTALLED; do [ "$installed" = "\${@: -1}" ] && { echo 'install ok installed'; exit 0; }; done; exit 1`
  )
  makeCommand(
    'apt-get',
    `case " $* " in *' indextargets '*) printf 'noble main Packages\\n'; exit 0 ;; esac
echo "$*" >> "$CI_APT_CALL_LOG"
case "$CI_APT_RESULT" in
  success) echo installed; exit 0 ;;
  fail-once) [ "$(wc -l < "$CI_APT_CALL_LOG")" -eq 1 ] && exit 100 || exit 0 ;;
  partial-uris) [ "$(wc -l < "$CI_APT_CALL_LOG")" -eq 1 ] && { echo stale.deb; exit 100; } || { echo current.deb; exit 0; } ;;
  timeout) exit 124 ;;
  fail) exit 100 ;;
  microsoft-403) grep -qsE '^[[:space:]]*deb.*packages[.]microsoft[.]com' "$CI_APT_ROOT"/etc/apt/sources.list.d/*.list &&
    { echo 'E: Failed to fetch https://packages.microsoft.com/ubuntu/24.04/prod/dists/noble/InRelease  403  Forbidden' >&2; exit 100; }
    exit 0 ;;
esac`
  )
  const mirrorList = join(dir, 'etc/apt/apt-mirrors.txt')
  mkdirSync(join(dir, 'etc/apt/sources.list.d'), { recursive: true })
  for (const [name, body] of Object.entries(sources)) {
    writeFileSync(join(dir, 'etc/apt/sources.list.d', name), body)
  }
  writeFileSync(mirrorList, 'http://azure.archive.ubuntu.com/ubuntu/\tpriority:1\n')
  if (ubuntuCodename) {
    writeFileSync(join(dir, 'etc/os-release'), `UBUNTU_CODENAME=${ubuntuCodename}\n`)
  }
  const addedSource = join(dir, 'etc/apt/sources.list.d/orca-ubuntu-fallback.sources')
  const callLog = join(dir, 'calls')
  const timeoutLog = join(dir, 'timeouts')
  const output = spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      CI_APT_RESULT: result,
      CI_APT_CALL_LOG: callLog,
      CI_APT_TIMEOUT_LOG: timeoutLog,
      CI_APT_TIMEOUT: timeoutOverride,
      CI_APT_ROOT: dir,
      CI_APT_INSTALLED: installed
    }
  })
  const lines = (path) => {
    try {
      return readFileSync(path, 'utf8').trim().split('\n')
    } catch {
      return []
    }
  }
  return {
    ...output,
    calls: lines(callLog),
    timeouts: lines(timeoutLog),
    mirrors: readFileSync(mirrorList, 'utf8'),
    source: (name) => readFileSync(join(dir, 'etc/apt/sources.list.d', name), 'utf8'),
    addedSource: (() => {
      try {
        return readFileSync(addedSource, 'utf8')
      } catch {
        return ''
      }
    })()
  }
}

describe('bounded CI apt', () => {
  it('preserves arguments while applying acquire and hard timeouts', () => {
    const result = runApt('success', ['install', '--print-uris', '-y', 'zsh', 'fish'])
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([
      '-o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30 install --print-uris -y zsh fish'
    ])
    expect(result.timeouts).toEqual([
      '--signal=TERM --kill-after=10s 120s apt-get -o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30 install --print-uris -y zsh fish'
    ])
  })

  it('uses the short deadline for update', () => {
    const result = runApt('success', ['update'])
    expect(result.timeouts[0]).toContain('--kill-after=10s 120s apt-get')
  })

  it('allows enough time for a real package install', () => {
    const result = runApt('success', ['install', '-y', 'fonts-noto-cjk'])
    expect(result.timeouts[0]).toContain('--kill-after=10s 600s apt-get')
  })

  it('accepts an explicit deadline override', () => {
    const result = runApt('success', ['install', '-y', 'zsh'], '75s')
    expect(result.timeouts[0]).toContain('--kill-after=10s 75s apt-get')
  })

  it('retries a failed attempt once and succeeds', () => {
    const result = runApt('fail-once', ['update'])
    expect(result.status).toBe(0)
    expect(result.calls).toHaveLength(2)
  })

  // Why (2026-11-11): runners could not resolve *.ubuntu.com, so a retry against the same
  // mirror list timed out again; the retry goes to a mirror under another domain.
  it('retries on the fallback mirror after a failed first attempt', () => {
    const result = runApt('fail-once', ['update'])
    expect(result.mirrors).toBe('http://mirrors.edge.kernel.org/ubuntu/\tpriority:1\n')
    expect(result.stderr).toContain('apt-get update failed (exit 100); retrying once')
  })

  it('keeps the image mirror when the first attempt succeeds', () => {
    const result = runApt('success', ['update'])
    expect(result.mirrors).toBe('http://azure.archive.ubuntu.com/ubuntu/\tpriority:1\n')
  })

  it('refreshes the package lists from the fallback before retrying an install', () => {
    const result = runApt('fail-once', ['install', '-y', 'zsh'])
    expect(result.status).toBe(0)
    expect(result.calls.map((call) => call.split(' ').at(-1))).toEqual(['zsh', 'update', 'zsh'])
    expect(result.timeouts[1]).toContain('--kill-after=10s 120s apt-get')
  })

  // Why (2026-11-19): e2e 1-of-15 landed on a runner image whose only apt source was
  // packages.microsoft.com; the retry must add an Ubuntu source before it updates again.
  it('adds an Ubuntu source before retrying an install on an image that has none', () => {
    const result = runApt('fail-once', ['install', '-y', 'build-essential'], '', '', 'noble')
    expect(result.status).toBe(0)
    expect(result.addedSource).toContain('Suites: noble noble-updates noble-security')
    expect(result.calls.map((call) => call.split(' ').at(-1))).toEqual([
      'build-essential',
      'update',
      'build-essential'
    ])
    expect(result.stderr).toContain('no Ubuntu apt source on this image; added')
  })

  // Why (2026-12-13): packages.microsoft.com answered 403 to both updates of merge-queue run
  // 49153652159, and the mirror fallback leaves that source in place.
  it('retries an update without packages.microsoft.com when that source is refused', () => {
    const result = runApt('microsoft-403', ['update'], '', '', '', {
      'microsoft-prod.list': MICROSOFT_AND_PPA
    })
    expect(result.status).toBe(0)
    expect(result.calls).toHaveLength(2)
    expect(result.source('microsoft-prod.list')).toBe(
      [
        '# deb [arch=amd64,armhf,arm64] https://packages.microsoft.com/ubuntu/24.04/prod noble main',
        'deb https://ppa.launchpadcontent.net/fish-shell/release-4/ubuntu noble main',
        ''
      ].join('\n')
    )
    expect(result.stderr).toContain('disabled packages.microsoft.com in ')
  })

  it('disables only the packages.microsoft.com stanza of a deb822 source', () => {
    const result = runApt('fail-once', ['update'], '', '', '', {
      'mixed.sources': MIXED_DEB822
    })
    expect(result.status).toBe(0)
    expect(result.source('mixed.sources')).toBe(
      [
        'Enabled: no',
        'Types: deb',
        'URIs: https://packages.microsoft.com/repos/azure-cli/',
        'Suites: noble',
        'Components: main',
        '',
        'Types: deb',
        'URIs: http://mirrors.edge.kernel.org/ubuntu/',
        'Suites: noble',
        'Components: main universe',
        ''
      ].join('\n')
    )
  })

  it('keeps packages.microsoft.com when the first attempt succeeds', () => {
    const result = runApt('success', ['update'], '', '', '', {
      'microsoft-prod.list': MICROSOFT_AND_PPA
    })
    expect(result.source('microsoft-prod.list')).toBe(MICROSOFT_AND_PPA)
  })

  it('adds no Ubuntu source when the first attempt succeeds', () => {
    const result = runApt('success', ['install', '-y', 'zsh'], '', '', 'noble')
    expect(result.addedSource).toBe('')
  })

  // Why (2026-11-11): build e2e app timed out on apt for packages the image already ships.
  it('skips apt when every requested package is already installed', () => {
    const result = runApt(
      'fail',
      ['install', '-y', 'build-essential', 'python3'],
      '',
      'build-essential python3'
    )
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([])
    expect(result.stderr).toContain('already installed: build-essential python3')
  })

  it('reads package names past apt options', () => {
    const result = runApt(
      'fail',
      ['install', '-y', '-o', 'Dir::Cache::Archives=/tmp/a/', '--no-install-recommends', 'zsh'],
      '',
      'zsh'
    )
    expect(result.calls).toEqual([])
  })

  it('installs when any requested package is missing', () => {
    const result = runApt('success', ['install', '-y', 'zsh', 'fish'], '', 'zsh')
    expect(result.calls).toHaveLength(1)
  })

  it('still resolves archive URIs for installed packages', () => {
    const result = runApt('success', ['install', '--print-uris', '-qq', '-y', 'zsh'], '', 'zsh')
    expect(result.calls).toHaveLength(1)
  })

  it('preserves stdout for ordinary installs', () => {
    const result = runApt('success', ['install', '-y', 'zsh'])
    expect(result.stdout).toBe('installed\n')
  })

  it('discards partial print-uris output from a failed attempt', () => {
    const result = runApt('partial-uris', ['install', '--print-uris', '-qq', '-y', 'zsh'])
    expect(result.status).toBe(0)
    expect(result.calls).toHaveLength(3)
    expect(result.stdout).toBe('current.deb\n')
  })

  it('reports exhaustion after a hard timeout instead of hanging', () => {
    const result = runApt('timeout', ['update'])
    expect(result.status).toBe(124)
    expect(result.calls).toHaveLength(2)
    expect(result.stderr).toContain('apt-get update failed after 2 attempts (exit 124)')
  })

  it('preserves a non-timeout failure exit code', () => {
    const result = runApt('fail', ['install', '-y', 'zsh'])
    expect(result.status).toBe(100)
    expect(result.calls).toHaveLength(3)
  })
})

import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  disableCodexSharedServerAutoStart,
  readFeatureEnabled,
  resolveCodexSharedServerBinary,
  stopCodexSharedServer
} from './codex-shared-server-fix'

const posix = process.platform !== 'win32'
const homes: string[] = []

afterEach(() => {
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true })
  }
})

/** A stand-in for Codex's installed binary that logs its argv and answers `features list`. */
function homeWithFakeCodex(featureState: 'true' | 'false', exitCode = 0): string {
  const home = mkdtempSync('/tmp/cx-fix-')
  homes.push(home)
  const bin = join(home, 'packages', 'standalone', 'current', 'bin')
  mkdirSync(bin, { recursive: true })
  mkdirSync(join(home, 'app-server-control'))
  const program = join(bin, 'codex')
  writeFileSync(
    program,
    `#!/bin/sh
echo "$CODEX_HOME|$*" >> "$CODEX_HOME/argv.log"
if [ "$1" = features ] && [ "$2" = list ]; then
  echo "undo                 stable  false"
  echo "daemon_auto_start    stable  ${featureState}"
fi
exit ${exitCode}
`
  )
  chmodSync(program, 0o755)
  return home
}

function loggedCalls(home: string): string[] {
  return readFileSync(join(home, 'argv.log'), 'utf8').trim().split('\n')
}

describe('readFeatureEnabled', () => {
  it('reads the last column of the matching row', () => {
    const list = 'daemon_auto_start  stable  false\nother  beta  true\n'
    expect(readFeatureEnabled(list, 'daemon_auto_start')).toBe(false)
    expect(readFeatureEnabled(list, 'other')).toBe(true)
    expect(readFeatureEnabled(list, 'missing')).toBeNull()
    expect(readFeatureEnabled('daemon_auto_start stable maybe', 'daemon_auto_start')).toBeNull()
  })
})

describe.runIf(posix)('the Codex shared server fix', () => {
  it('finds no binary when Codex was not installed into this home', async () => {
    const home = mkdtempSync('/tmp/cx-fix-')
    homes.push(home)
    expect(await resolveCodexSharedServerBinary(home)).toBeNull()
    expect(await disableCodexSharedServerAutoStart(home)).toBe(false)
  })

  it('turns off auto-start in the pane home and confirms it with features list', async () => {
    const home = homeWithFakeCodex('false')
    expect(await disableCodexSharedServerAutoStart(home)).toBe(true)
    expect(loggedCalls(home)).toEqual([
      `${home}|features disable daemon_auto_start`,
      `${home}|features list`
    ])
  })

  it('reports failure when managed config keeps the feature on', async () => {
    expect(await disableCodexSharedServerAutoStart(homeWithFakeCodex('true'))).toBe(false)
  })

  it('reports failure when the disable command fails', async () => {
    const home = homeWithFakeCodex('false', 1)
    expect(await disableCodexSharedServerAutoStart(home)).toBe(false)
    expect(loggedCalls(home)).toEqual([`${home}|features disable daemon_auto_start`])
  })

  it('counts a stop as done only once no server answers', async () => {
    const home = homeWithFakeCodex('false')
    expect(await stopCodexSharedServer(home)).toBe(true)
    expect(loggedCalls(home)).toEqual([`${home}|app-server daemon stop`])
  })
})

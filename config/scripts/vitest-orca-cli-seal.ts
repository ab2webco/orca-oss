import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, delimiter, join, resolve } from 'node:path'
import { afterAll } from 'vitest'

// Why for every file: a member pane exports its real ORCA_GAME_CLI, and a hook suite that forgot
// to pin ORCA_CLI_COMMAND commented on and moved a real ticket (ORCA-1018, ORCA-1029). CI sets none,
// so only a pane run could catch it. A suite's own stub, earlier on its PATH or pinned, still wins.
const ORCA_CLI_TRAP_DIR = resolve(__dirname, 'orca-cli-trap')
const ORCA_CLI_ENV_KEYS = ['ORCA_GAME_CLI', 'ORCA_CLI_COMMAND'] as const
// The shim dir Orca puts on its Linux terminals' PATH; orca_cli.py accepts its `orca` by dir name.
const LINUX_SHIM_DIR = 'linux-orca-cli-shim'

/** The trap first, so `orca` and `orca-ide` find it before any real one, and no Linux shim dir. */
function sealedPath(path: string | undefined): string {
  const kept = (path ?? '')
    .split(delimiter)
    .filter((dir) => dir && dir !== ORCA_CLI_TRAP_DIR && basename(dir) !== LINUX_SHIM_DIR)
  return [ORCA_CLI_TRAP_DIR, ...kept].join(delimiter)
}

function readOrcaCliTrapHits(log: string | undefined): string[] {
  if (!log || !existsSync(log)) {
    return []
  }
  return readFileSync(log, 'utf8').split('\n').filter(Boolean)
}

function describeOrcaCliTrapHits(hits: string[]): string {
  return (
    `A test ran the Orca CLI without stubbing it:\n${hits.map((hit) => `  ${hit}`).join('\n')}\n` +
    '  From a member pane that would be the real CLI and the real board (ORCA-1029). Put a stub\n' +
    '  `orca` first on the spawned PATH and pin ORCA_CLI_COMMAND to it.'
  )
}

for (const key of ORCA_CLI_ENV_KEYS) {
  delete process.env[key]
}
process.env.PATH = sealedPath(process.env.PATH)
const trapLog = join(tmpdir(), `orca-cli-trap-${randomUUID()}.log`)
process.env.ORCA_CLI_TRAP_LOG = trapLog

afterAll(() => {
  const hits = readOrcaCliTrapHits(trapLog)
  rmSync(trapLog, { force: true })
  if (hits.length > 0) {
    throw new Error(describeOrcaCliTrapHits(hits))
  }
})

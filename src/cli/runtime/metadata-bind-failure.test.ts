import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getRuntimeBindFailurePath } from '../../shared/runtime-bootstrap'
import { readMetadata } from './metadata'

/** A PID no kernel hands out: process.kill(pid, 0) answers ESRCH for it. */
const DEAD_PID = 2_147_483_647
const BIND_MESSAGE = 'Unix socket path exceeds the 104-byte macOS sun_path limit'

let userDataPath: string

beforeEach(() => {
  userDataPath = mkdtempSync(join(tmpdir(), 'orca-bind-failure-'))
})

afterEach(() => {
  rmSync(userDataPath, { recursive: true, force: true })
})

function seedBindFailure(pid: number): void {
  writeFileSync(
    getRuntimeBindFailurePath(userDataPath),
    JSON.stringify({ pid, message: BIND_MESSAGE, failedAt: Date.now() })
  )
}

describe('readMetadata with no metadata file', () => {
  it('says the running app could not bind its socket', () => {
    seedBindFailure(process.pid)

    expect(() => readMetadata(userDataPath)).toThrow(
      `Orca Lab is running (pid ${process.pid}), but its runtime could not bind its socket: ${BIND_MESSAGE}`
    )
  })

  it('ignores a bind failure left by an app that has exited', () => {
    seedBindFailure(DEAD_PID)

    expect(() => readMetadata(userDataPath)).toThrow('Could not read Orca Lab runtime metadata')
  })

  it('keeps the unreadable-metadata error when no bind failure was recorded', () => {
    expect(() => readMetadata(userDataPath)).toThrow('Could not read Orca Lab runtime metadata')
  })
})

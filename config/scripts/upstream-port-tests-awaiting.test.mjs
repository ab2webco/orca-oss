import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { parseTestsAwaitingPort, readTestsAwaitingPort } from './upstream-port-tests-awaiting.mjs'
import { parseVerbatimManifest, VERBATIM_MANIFEST_PATH } from './upstream-verbatim.mjs'

const REPO_ROOT = path.join(import.meta.dirname, '..', '..')
const entries = readTestsAwaitingPort(REPO_ROOT)

describe('parsing the tests awaiting port', () => {
  it('reads a path and its reason, ignoring comments and blank lines', () => {
    expect(parseTestsAwaitingPort('# header\n\na/b.test.ts # why it waits\n')).toEqual([
      { file: 'a/b.test.ts', reason: 'why it waits' }
    ])
  })
})

// Why: the list may only hold copied upstream tests, each with a reason, so no test of ours hides there.
describe('the tests awaiting port', () => {
  const verbatim = new Set(
    parseVerbatimManifest(readFileSync(path.join(REPO_ROOT, VERBATIM_MANIFEST_PATH), 'utf8'))
  )

  it('lists only existing verbatim upstream test files, each with a reason', () => {
    const bad = entries.filter(
      ({ file, reason }) =>
        !reason ||
        !/\.test\.tsx?$/.test(file) ||
        !verbatim.has(file) ||
        !existsSync(path.join(REPO_ROOT, file))
    )
    expect(bad).toEqual([])
  })

  it('names each file once', () => {
    const files = entries.map(({ file }) => file)
    expect(new Set(files).size).toBe(files.length)
  })

  it('keeps them out of the vitest run through the shared config', () => {
    const config = readFileSync(path.join(REPO_ROOT, 'config/vitest.config.ts'), 'utf8')
    expect(config).toMatch(/readTestsAwaitingPort\(\)/)
  })
})

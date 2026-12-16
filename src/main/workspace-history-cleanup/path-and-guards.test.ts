import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  existsSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  claudeProjectDirName,
  deleteClaudeTranscriptsForWorkspace
} from './claude-transcripts-for-workspace'
import { pathExists } from './delete-workspace-history'
import { isSameWorkspacePath } from './workspace-path-match'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ws-guards-'))
})
afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

describe('isSameWorkspacePath', () => {
  it('matches a forward-slash worktree id against a backslash Windows cwd', () => {
    expect(isSameWorkspacePath('C:\\Users\\me\\ws-a', 'C:/Users/me/ws-a')).toBe(true)
    expect(isSameWorkspacePath('c:\\Users\\me\\ws-a\\', 'C:/Users/me/ws-a')).toBe(true)
  })
  it('never matches a sibling that shares the prefix', () => {
    expect(isSameWorkspacePath('C:\\Users\\me\\ws-ab', 'C:/Users/me/ws-a')).toBe(false)
    expect(isSameWorkspacePath('/w/ws-ab', '/w/ws-a')).toBe(false)
  })
})

describe('pathExists', () => {
  it('is false only for a missing path', async () => {
    expect(await pathExists(join(root, 'nope'))).toBe(false)
    expect(await pathExists(root)).toBe(true)
  })
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'fails closed when the check is denied',
    async () => {
      const locked = join(root, 'locked')
      mkdirSync(join(locked, 'ws'), { recursive: true })
      chmodSync(locked, 0o000)
      try {
        expect(await pathExists(join(locked, 'ws'))).toBe(true)
      } finally {
        chmodSync(locked, 0o700)
      }
    }
  )
})

describe('deleteClaudeTranscriptsForWorkspace guards', () => {
  const WS = '/work/ws-a'
  function dir(): string {
    const d = join(root, claudeProjectDirName(WS))
    mkdirSync(d, { recursive: true })
    return d
  }
  it('keeps a transcript with no cwd record and its project folder', async () => {
    const d = dir()
    const file = join(d, 's1.jsonl')
    writeFileSync(file, `${JSON.stringify({ type: 'summary' })}\n`)
    expect(await deleteClaudeTranscriptsForWorkspace([root], WS)).toBe(0)
    expect(existsSync(file)).toBe(true)
  })
  it('keeps the project folder and index while another workspace transcript remains', async () => {
    const d = dir()
    writeFileSync(join(d, 'mine.jsonl'), `${JSON.stringify({ cwd: WS })}\n`)
    writeFileSync(join(d, 'other.jsonl'), `${JSON.stringify({ cwd: '/work/ws_a' })}\n`)
    writeFileSync(join(d, 'sessions-index.json'), '{}')
    expect(await deleteClaudeTranscriptsForWorkspace([root], WS)).toBe(1)
    expect(existsSync(join(d, 'other.jsonl'))).toBe(true)
    expect(readFileSync(join(d, 'sessions-index.json'), 'utf8')).toBe('{}')
  })
  it('removes the project folder once no transcript is left', async () => {
    const d = dir()
    writeFileSync(join(d, 'mine.jsonl'), `${JSON.stringify({ cwd: WS })}\n`)
    await deleteClaudeTranscriptsForWorkspace([root], WS)
    expect(existsSync(d)).toBe(false)
  })
})

describe('both removal paths call the cleanup', () => {
  it.each(['../ipc/worktrees.ts', '../runtime/orca-runtime.ts'])('%s', (rel) => {
    const src = readFileSync(join(__dirname, rel), 'utf8')
    expect(src).toContain('deleteHistoryOfRemovedWorkspace(store, worktreeId, hostId)')
  })
})

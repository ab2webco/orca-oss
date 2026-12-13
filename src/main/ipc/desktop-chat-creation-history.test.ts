import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DesktopChatCreationHistory } from './desktop-chat-creation-history'

const create = (sessionId: unknown) => ({ envelope: { sessionId, clientOperationId: 'op' } })

describe('DesktopChatCreationHistory', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orca-chat-history-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('records only agentSession.create calls that carry a session id', () => {
    const history = new DesktopChatCreationHistory(dir)
    history.recordCreate('env-1', 'agentSession.create', create('chat-a'))
    history.recordCreate('env-1', 'agentSession.send', create('chat-b'))
    history.recordCreate('env-1', 'agentSession.create', create(42))
    history.recordCreate('env-1', 'agentSession.create', { sessionId: 'chat-c' })
    history.recordCreate('env-2', 'agentSession.create', create('chat-d'))

    expect(history.sessionIds().sort()).toEqual(['chat-a', 'chat-d'])
  })

  it('keeps the ids across a restart, private to the user, until the host is removed', () => {
    const first = new DesktopChatCreationHistory(dir)
    first.recordCreate('env-1', 'agentSession.create', create('chat-a'))
    first.recordCreate('env-2', 'agentSession.create', create('chat-b'))
    if (process.platform !== 'win32') {
      expect(statSync(join(dir, 'desktop-chat-creation-history.json')).mode & 0o777).toBe(0o600)
    }

    const second = new DesktopChatCreationHistory(dir)
    expect(second.sessionIds().sort()).toEqual(['chat-a', 'chat-b'])

    second.removeEnvironment('env-1')
    expect(new DesktopChatCreationHistory(dir).sessionIds()).toEqual(['chat-b'])
  })

  it('reads past a damaged file and drops entries that are not id lists', () => {
    const file = join(dir, 'desktop-chat-creation-history.json')
    writeFileSync(file, JSON.stringify({ good: ['chat-a'], bad: 'chat-b', mixed: ['x', 1] }))
    expect(new DesktopChatCreationHistory(dir).sessionIds()).toEqual(['chat-a'])

    writeFileSync(file, '{not json')
    const history = new DesktopChatCreationHistory(dir)
    expect(history.sessionIds()).toEqual([])
    history.recordCreate('env-1', 'agentSession.create', create('chat-c'))
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ 'env-1': ['chat-c'] })
  })
})

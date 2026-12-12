import { describe, expect, it, vi } from 'vitest'

const sshTitles = vi.hoisted(() => vi.fn(async () => ({ titles: [] })))
vi.mock('./ssh', () => ({ requestActiveSshAiVaultSessionTitles: sshTitles }))

import { resolveAiVaultSessionTitlesByHost } from './ai-vault-session-title-routing'

describe('resolveAiVaultSessionTitlesByHost over SSH', () => {
  it('asks the relay for Claude and Codex titles only', async () => {
    await resolveAiVaultSessionTitlesByHost({
      executionHostScope: 'ssh:target-1',
      requests: [
        { agent: 'claude', sessionId: 'c1' },
        { agent: 'antigravity', sessionId: 'a1' },
        { agent: 'codex', sessionId: 'x1' }
      ]
    })

    expect(sshTitles).toHaveBeenCalledWith('target-1', {
      requests: [
        { agent: 'claude', sessionId: 'c1' },
        { agent: 'codex', sessionId: 'x1' }
      ]
    })
  })
})

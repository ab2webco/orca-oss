import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RelayAgentHookServer } from './agent-hook-server'

describe('the relay hook server and the guest’s Claude agent-view mod', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'relay-agent-view-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  async function checkIn(forwardClaudeAgentView?: (body: unknown) => Promise<unknown>) {
    const server = new RelayAgentHookServer({
      endpointDir: dir,
      forward: vi.fn(),
      forwardClaudeAgentView
    })
    await server.start()
    try {
      const { port, token } = server.getCoordinates()
      const response = await fetch(`http://127.0.0.1:${port}/claude/agent-view`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Orca-Agent-Hook-Token': token },
        body: JSON.stringify({ action: 'take' })
      })
      return { status: response.status, body: await response.json() }
    } finally {
      server.stop()
    }
  }

  it('hands the check-in to the desktop and returns its reply to the mod', async () => {
    const forward = vi.fn(async () => ({ registered: true }))
    expect(await checkIn(forward)).toEqual({ status: 200, body: { registered: true } })
    expect(forward).toHaveBeenCalledWith({ action: 'take' })
  })

  it('answers an empty object when no desktop is attached', async () => {
    expect(await checkIn()).toEqual({ status: 200, body: {} })
  })
})

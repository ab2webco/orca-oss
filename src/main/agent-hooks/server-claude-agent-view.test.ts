import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AgentHookServer, _internals } from './server'
import { buildBody, PANE } from './server.test-fixtures'

beforeEach(() => _internals.resetCachesForTests())
let server: AgentHookServer | undefined
let userData = ''
beforeEach(() => {
  userData = mkdtempSync(join(tmpdir(), 'agent-view-server-'))
})
afterEach(() => {
  server?.stop()
  server = undefined
  rmSync(userData, { recursive: true, force: true })
})

async function post(env: Record<string, string>, path: string, body: unknown): Promise<Response> {
  return fetch(`http://127.0.0.1:${env.ORCA_AGENT_HOOK_PORT}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Orca-Agent-Hook-Token': env.ORCA_AGENT_HOOK_TOKEN
    },
    body: JSON.stringify(body)
  })
}

const register = (sessionId: string, instanceId = 'inst-1') => ({
  action: 'register',
  paneKey: PANE,
  sessionId,
  instanceId,
  keybindings: '',
  configDir: '/home/me/.claude'
})

describe('the hook server and Claude’s agent-view mod', () => {
  it('registers the mod of a pane whose Claude it knows, and refuses one it does not', async () => {
    server = new AgentHookServer()
    await server.start({ env: 'production', userDataPath: userData })
    const env = server.buildPtyEnv()
    const refused = await post(env, '/claude/agent-view', register('s1'))
    expect(await refused.json()).toEqual({})

    await post(env, '/hook/claude', {
      ...buildBody({ hook_event_name: 'UserPromptSubmit', prompt: 'hi', session_id: 's1' }),
      providerSession: { key: 'session_id', id: 's1' }
    })
    const accepted = await post(env, '/claude/agent-view', register('s1'))
    expect(await accepted.json()).toMatchObject({ registered: true, durable: true })

    // A different Claude session in that pane (after /clear) is not the one the mod vouched for.
    const other = await post(env, '/claude/agent-view', register('s2', 'inst-2'))
    expect(await other.json()).toEqual({})
  })

  it('rejects a check-in without the hook token', async () => {
    server = new AgentHookServer()
    await server.start({ env: 'production', userDataPath: userData })
    const env = server.buildPtyEnv()
    const response = await fetch(`http://127.0.0.1:${env.ORCA_AGENT_HOOK_PORT}/claude/agent-view`, {
      method: 'POST',
      body: JSON.stringify(register('s1'))
    })
    expect(response.status).toBe(403)
  })
})

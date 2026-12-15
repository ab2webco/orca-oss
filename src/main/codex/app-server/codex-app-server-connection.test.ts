import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { openCodexAppServerConnection } from './codex-app-server-connection'

const SCRIPTED_CLI = fileURLToPath(
  new URL('../__fixtures__/codex-app-server-scripted-cli.mjs', import.meta.url)
)

function launch(args: string[] = [SCRIPTED_CLI, 'app-server']) {
  return { command: process.execPath, args, cwd: process.cwd(), env: { ...process.env } }
}

describe('openCodexAppServerConnection', () => {
  it('initializes, answers requests in order and streams notifications', async () => {
    const notifications: string[] = []
    const connection = await openCodexAppServerConnection(launch(), {
      onNotification: (method) => notifications.push(method)
    })
    const opened = (await connection.request('thread/start', { cwd: process.cwd() })) as {
      thread: { id: string }
    }
    expect(opened.thread.id).toBe('wsl-lane-codex-thread')
    await connection.request('turn/start', { threadId: opened.thread.id, input: [] })
    await expect.poll(() => notifications).toContain('item/agentMessage/delta')
    expect(await connection.close()).toBe(true)
    expect(connection.closed).toBe(true)
  })

  it('hands a server request to its handler and writes the reply back', async () => {
    const requests: string[] = []
    let replied = false
    const connection = await openCodexAppServerConnection(launch(), {
      onServerRequest: (request) => {
        requests.push(request.method)
        connection.respond(request.id, { decision: 'decline' })
        replied = true
      }
    })
    await connection.request('turn/start', { threadId: 't', input: [] })
    await expect.poll(() => replied).toBe(true)
    expect(requests).toEqual(['item/commandExecution/requestApproval'])
    await connection.close()
  })

  it('rejects with the child exit when the CLI has no app-server', async () => {
    await expect(openCodexAppServerConnection(launch([SCRIPTED_CLI, 'exec']))).rejects.toThrow(
      /app-server|exited|closed/i
    )
  })

  it('refuses a request once closed', async () => {
    const connection = await openCodexAppServerConnection(launch())
    await connection.close()
    await expect(connection.request('model/list')).rejects.toThrow(/closed/)
  })
})

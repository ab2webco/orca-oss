import { afterAll, describe, expect, it } from 'vitest'
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { removeAgentBrowserCdpConfig, writeAgentBrowserCdpConfig } from './agent-browser-cdp-target'

describe('agent-browser CDP config file', () => {
  const written: string[] = []

  afterAll(() => {
    for (const path of written) {
      rmSync(dirname(path), { recursive: true, force: true })
    }
  })

  it('names the endpoint as cdp in a file only this user can read, and removes it', async () => {
    const path = await writeAgentBrowserCdpConfig('ws://127.0.0.1:9222/token')
    written.push(path)

    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ cdp: 'ws://127.0.0.1:9222/token' })
    if (process.platform !== 'win32') {
      expect(statSync(path).mode & 0o777).toBe(0o600)
      expect(statSync(dirname(path)).mode & 0o777).toBe(0o700)
    }
    const second = await writeAgentBrowserCdpConfig('ws://127.0.0.1:9333/other')
    expect(second).not.toBe(path)

    await removeAgentBrowserCdpConfig(path)
    await removeAgentBrowserCdpConfig(second)
    expect(existsSync(path)).toBe(false)
    expect(existsSync(second)).toBe(false)
  })
})

import { afterAll, describe, expect, it } from 'vitest'
import { chmodSync, existsSync, readFileSync, rmSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import * as cdpTarget from './agent-browser-cdp-target'
import { removeAgentBrowserCdpConfig, writeAgentBrowserCdpConfig } from './agent-browser-cdp-target'

const posixNonRoot = process.platform !== 'win32' && process.getuid?.() !== 0

describe('agent-browser CDP config file', () => {
  const written: string[] = []

  afterAll(() => {
    for (const path of written) {
      if (existsSync(dirname(path))) {
        chmodSync(dirname(path), 0o700)
      }
      rmSync(dirname(path), { recursive: true, force: true })
    }
  })

  async function write(endpoint: string): Promise<string> {
    const path = await writeAgentBrowserCdpConfig(endpoint)
    written.push(path)
    return path
  }

  it('names the endpoint as cdp in a file only this user can read, and removes it', async () => {
    const path = await write('ws://127.0.0.1:9222/token')

    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ cdp: 'ws://127.0.0.1:9222/token' })
    if (process.platform !== 'win32') {
      expect(statSync(path).mode & 0o777).toBe(0o600)
      expect(statSync(dirname(path)).mode & 0o777).toBe(0o700)
    }
    const second = await write('ws://127.0.0.1:9333/other')
    expect(second).not.toBe(path)

    await removeAgentBrowserCdpConfig(path)
    await removeAgentBrowserCdpConfig(second)
    expect(existsSync(path)).toBe(false)
    expect(existsSync(second)).toBe(false)
  })

  it('keeps writing configs after a temp cleaner removed an earlier one', async () => {
    const first = await write('ws://127.0.0.1:9222/first')
    rmSync(dirname(first), { recursive: true, force: true })

    const next = await write('ws://127.0.0.1:9222/next')
    expect(JSON.parse(readFileSync(next, 'utf8'))).toEqual({ cdp: 'ws://127.0.0.1:9222/next' })
  })

  it.runIf(posixNonRoot)('does not reject when the file cannot be removed', async () => {
    const path = await write('ws://127.0.0.1:9222/stuck')
    chmodSync(dirname(path), 0o500)

    await expect(removeAgentBrowserCdpConfig(path)).resolves.toBeUndefined()
  })

  it('removes every live config synchronously at quit', async () => {
    const paths = [await write('ws://127.0.0.1:9222/a'), await write('ws://127.0.0.1:9222/b')]

    cdpTarget.removeAllAgentBrowserCdpConfigsSync()

    for (const path of paths) {
      expect(existsSync(dirname(path))).toBe(false)
    }
  })
})

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { request } from 'node:http'
import WebSocket from 'ws'
import type { WebContents } from 'electron'
import { CdpWsProxy } from './cdp-ws-proxy'
import {
  connect,
  createMockWebContents,
  getSendCommandMethods,
  sendAndReceive,
  type MockWebContents
} from './cdp-ws-proxy-test-harness'

vi.mock('electron', () => ({
  webContents: { fromId: vi.fn() }
}))

function rejectedUpgradeStatus(endpoint: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(endpoint, { headers })
    ws.on('open', () => {
      ws.close()
      reject(new Error('handshake was accepted'))
    })
    ws.on('unexpected-response', (_req, res) => {
      resolve(res.statusCode ?? 0)
      ws.terminate()
    })
    ws.on('error', () => {})
  })
}

function httpStatus(port: number, path: string, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers: { Host: host } }, (res) => {
      res.resume()
      resolve(res.statusCode ?? 0)
    })
    req.on('error', reject)
    req.end()
  })
}

// Ported from stablyai/orca #37938's origin guard, without its per-session token.
describe('CdpWsProxy loopback request guard', () => {
  let mock: MockWebContents
  let proxy: CdpWsProxy
  let endpoint: string

  beforeEach(async () => {
    mock = createMockWebContents()
    proxy = new CdpWsProxy(mock.webContents as unknown as WebContents)
    endpoint = await proxy.start()
  })

  afterEach(async () => {
    await proxy.stop()
  })

  it('refuses a websocket handshake from a web page origin', async () => {
    for (const origin of ['https://evil.example', 'null']) {
      await expect(rejectedUpgradeStatus(endpoint, { Origin: origin })).resolves.toBe(403)
    }
  })

  it('refuses a websocket handshake carrying a rebound Host', async () => {
    await expect(
      rejectedUpgradeStatus(endpoint, { Host: `evil.example:${proxy.getPort()}` })
    ).resolves.toBe(403)
  })

  it('keeps the automation client connected when a web page tries to take over', async () => {
    const client = await connect(endpoint)
    await rejectedUpgradeStatus(endpoint, { Origin: 'https://evil.example' })

    mock.webContents.debugger.sendCommand.mockResolvedValueOnce({ ok: true })
    const response = await sendAndReceive(client, { id: 7, method: 'DOM.getDocument' })

    expect(response.result).toEqual({ ok: true })
    expect(getSendCommandMethods(mock)).not.toContain('Network.getAllCookies')
    client.close()
  })

  it('accepts the agent client addressed to localhost', async () => {
    const client = await connect(`ws://localhost:${proxy.getPort()}`)
    mock.webContents.debugger.sendCommand.mockResolvedValueOnce({ ok: true })
    await expect(sendAndReceive(client, { id: 1, method: 'DOM.getDocument' })).resolves.toEqual(
      expect.objectContaining({ result: { ok: true } })
    )
    client.close()
  })

  it('refuses discovery requests whose Host is not loopback', async () => {
    await expect(
      httpStatus(proxy.getPort(), '/json/version', `evil.example:${proxy.getPort()}`)
    ).resolves.toBe(403)
  })

  it('still answers discovery requests addressed to loopback', async () => {
    const port = proxy.getPort()
    await expect(httpStatus(port, '/json/version', `127.0.0.1:${port}`)).resolves.toBe(200)
    await expect(httpStatus(port, '/json/version', `localhost:${port}`)).resolves.toBe(200)
  })
})

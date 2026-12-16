import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { probeCodexSharedServer } from './codex-shared-server-probe'

const posix = process.platform !== 'win32'
const homes: string[] = []
const servers: Server[] = []

function codexHome(): string {
  // Why /tmp: the socket path must stay under the sun_path limit.
  const home = mkdtempSync(join(posix ? '/tmp' : tmpdir(), 'cx-'))
  homes.push(home)
  mkdirSync(join(home, 'app-server-control'))
  return home
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))))
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true })
  }
})

describe.runIf(posix)('probeCodexSharedServer', () => {
  it('is live only while a server accepts on the control socket', async () => {
    const home = codexHome()
    const server = createServer((socket) => socket.end())
    servers.push(server)
    await new Promise<void>((listening) =>
      server.listen(join(home, 'app-server-control', 'app-server-control.sock'), listening)
    )
    expect(await probeCodexSharedServer(home)).toBe('live')
  })

  it('is absent when no socket exists', async () => {
    expect(await probeCodexSharedServer(codexHome())).toBe('absent')
  })

  it('is absent when a crashed server left its socket file behind', async () => {
    const home = codexHome()
    const socketPath = join(home, 'app-server-control', 'app-server-control.sock')
    const server = createServer()
    await new Promise<void>((listening) => server.listen(socketPath, listening))
    // Closing removes the file, so recreate a plain file where the socket was.
    await new Promise((done) => server.close(done))
    writeFileSync(socketPath, '')
    expect(await probeCodexSharedServer(home)).not.toBe('live')
  })
})

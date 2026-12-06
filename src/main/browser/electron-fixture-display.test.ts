import { spawnSync } from 'node:child_process'
import { createConnection, type Socket } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { startFixtureDisplay, type FixtureDisplay } from './electron-fixture-display'

const hasXvfb =
  process.platform === 'linux' && spawnSync('which', ['Xvfb'], { stdio: 'ignore' }).status === 0

function connect(display: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(`/tmp/.X11-unix/X${display.slice(1)}`)
    socket.once('connect', () => resolve(socket))
    socket.once('error', reject)
  })
}

describe.skipIf(!hasXvfb)('startFixtureDisplay under concurrent fixtures', () => {
  const started: FixtureDisplay[] = []
  const sockets: Socket[] = []
  afterEach(() => {
    sockets.splice(0).forEach((socket) => socket.destroy())
    started.splice(0).forEach((display) => display.stop())
  })

  // Why (ORCA-661): twenty simultaneous `xvfb-run --auto-servernum` runs handed two of them one
  // display and dropped a client in 4 of 5 rounds on ubuntu-24.04 (probe run 47589769234).
  it('gives twenty simultaneous fixtures distinct displays that all stay up', async () => {
    started.push(...(await Promise.all(Array.from({ length: 20 }, () => startFixtureDisplay()))))
    const displays = started.map((entry) => entry.display)
    expect(new Set(displays).size).toBe(displays.length)

    sockets.push(...(await Promise.all(displays.map((display) => connect(display)))))
    const closed: string[] = []
    sockets.forEach((socket, index) => socket.once('close', () => closed.push(displays[index])))
    await new Promise((resolve) => setTimeout(resolve, 1_000))

    expect(closed).toEqual([])
    expect(started.filter((entry) => entry.server.exitCode !== null)).toEqual([])
  }, 30_000)
})

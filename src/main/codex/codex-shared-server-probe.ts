import { createConnection } from 'node:net'
import { codexDaemonSocketPath } from './codex-daemon-socket-path-guard'

/** `absent` only on proof; anything the probe cannot settle is `unknown`. */
export type CodexSharedServerState = 'live' | 'absent' | 'unknown'

const CONNECT_TIMEOUT_MS = 1_000

function errorCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
}

// A crashed server can leave its socket file behind, so only a connect proves it is live.
function probeSocket(socketPath: string): Promise<CodexSharedServerState> {
  return new Promise((resolve) => {
    const socket = createConnection({ path: socketPath })
    const settle = (state: CodexSharedServerState): void => {
      socket.destroy()
      resolve(state)
    }
    socket.setTimeout(CONNECT_TIMEOUT_MS, () => settle('unknown'))
    socket.once('connect', () => settle('live'))
    socket.once('error', (error) => {
      const code = errorCode(error)
      settle(code === 'ECONNREFUSED' || code === 'ENOENT' ? 'absent' : 'unknown')
    })
  })
}

/** Upstream 1.4.309's probe without its Windows branch: we have no Windows process creation-time
 *  reader to tell a live server from a reused PID, so Windows stays `unknown` and shows no banner. */
export function probeCodexSharedServer(codexHome: string): Promise<CodexSharedServerState> {
  return process.platform === 'win32'
    ? Promise.resolve('unknown')
    : probeSocket(codexDaemonSocketPath(codexHome))
}

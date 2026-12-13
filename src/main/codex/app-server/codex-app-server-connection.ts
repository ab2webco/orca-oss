// Ours at upstream's path (ORCA-1728): upstream spawns through @orca/process-host and the daemon
// relay, which this repo does not carry. This keeps upstream's transport rules (verbatim record
// reader, dispatcher, handshake and exit errors) on a plain stdio child.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { killCodexAppServerProcessTree } from '../codex-app-server-session'
import { buildCodexAppServerExitError } from './codex-app-server-exit-error'
import { initializeCodexAppServerConnection } from './codex-app-server-handshake'
import { CodexAppServerTimeoutError } from './codex-app-server-session'
import { createCodexAppServerRecordDispatcher } from './codex-app-server-record-dispatch'
import { createCodexRecordReader } from './codex-agent-message-delta-merging'
import type {
  CodexAppServerConnection,
  CodexAppServerConnectionHandlers
} from './codex-app-server-connection-types'

export type CodexAppServerLaunch = {
  command: string
  args: string[]
  cwd: string
  env: NodeJS.ProcessEnv
}

export const DEFAULT_CODEX_REQUEST_TIMEOUT_MS = 30_000
const HANDSHAKE_TIMEOUT_MS = 15_000
const STDERR_TAIL_MAX_CHARS = 8192
const CLOSE_GRACE_MS = 2_000

export type CodexAppServerSpawn = (launch: CodexAppServerLaunch) => ChildProcessWithoutNullStreams

const spawnChild: CodexAppServerSpawn = (launch) =>
  spawn(launch.command, launch.args, {
    cwd: launch.cwd,
    env: launch.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true
  })

/** Spawns `codex app-server`, initializes it, and returns its JSON-RPC connection. */
export async function openCodexAppServerConnection(
  launch: CodexAppServerLaunch,
  handlers: CodexAppServerConnectionHandlers = {},
  spawnImpl: CodexAppServerSpawn = spawnChild
): Promise<CodexAppServerConnection> {
  const child = spawnImpl(launch)
  let stderrTail = ''
  let nextRequestId = 1
  let closing = false
  let exited = false
  let terminalError: Error | null = null
  const exitedPromise = new Promise<void>((resolve) => {
    child.once('close', () => resolve())
  })

  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL_MAX_CHARS)
  })

  const writeLine = (payload: Record<string, unknown>): void => {
    child.stdin.write(`${JSON.stringify(payload)}\n`)
  }
  const writeResponse = (payload: Record<string, unknown>): boolean => {
    if (exited || terminalError || child.stdin.destroyed || !child.stdin.writable) {
      return false
    }
    try {
      writeLine(payload)
      return true
    } catch {
      // The turn that asked is already gone with the child.
      return false
    }
  }

  const dispatcher = createCodexAppServerRecordDispatcher({
    handlers,
    writeResponse,
    onProtocolFailure: (error) => {
      end(error, true)
      killCodexAppServerProcessTree(child)
    }
  })

  // Why one place: several listeners can report one failure; the first, specific cause wins.
  function end(cause?: Error, protocolFailure = false): void {
    if (terminalError) {
      return
    }
    terminalError = buildCodexAppServerExitError(stderrTail, cause, protocolFailure)
    handlers.onClose?.(terminalError)
    dispatcher.failPending(terminalError)
  }

  child.on('error', (error) => end(error))
  child.stdin.on('error', (error) => {
    if (closing) {
      dispatcher.failPending(error)
      return
    }
    end(error)
    killCodexAppServerProcessTree(child)
  })
  child.once('close', () => {
    exited = true
    end()
    handlers.onExit?.(terminalError!, { expected: closing })
  })

  createCodexRecordReader({
    stdout: child.stdout,
    onRecord: (parsed, line) => {
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        handlers.onUnhandledFrame?.('frame:invalid-json', line)
        return
      }
      dispatcher.dispatch(parsed as Record<string, unknown>)
    },
    onRejected: (rejected) => {
      if (rejected.kind === 'invalid-json') {
        handlers.onUnhandledFrame?.('frame:invalid-json', rejected.line)
      } else {
        dispatcher.rejectOversized(rejected)
      }
    },
    onFatal: (error) => {
      end(error, true)
      killCodexAppServerProcessTree(child)
    }
  })

  const request: CodexAppServerConnection['request'] = (method, params, options = {}) => {
    if (closing) {
      return Promise.reject(new Error(`codex app-server connection is closed (${method})`))
    }
    if (terminalError) {
      return Promise.reject(terminalError)
    }
    const id = nextRequestId++
    const timeoutMs =
      options.timeoutMs === undefined ? DEFAULT_CODEX_REQUEST_TIMEOUT_MS : options.timeoutMs
    return new Promise<unknown>((resolve, reject) => {
      const timer =
        timeoutMs === null
          ? undefined
          : setTimeout(() => {
              dispatcher.timeOutPending(id)
              reject(
                new CodexAppServerTimeoutError(`codex app-server ${method} exceeded ${timeoutMs}ms`)
              )
            }, timeoutMs)
      dispatcher.addPending(id, { method, resolve, reject, timer, onReply: options.onReply })
      try {
        writeLine(params === undefined ? { method, id } : { method, id, params })
      } catch (error) {
        dispatcher.deletePending(id)
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  const connection: CodexAppServerConnection = {
    get pid() {
      return child.pid
    },
    get closed() {
      return closing || exited || terminalError !== null
    },
    request,
    notify: (method, params) => {
      if (exited || terminalError) {
        return
      }
      try {
        writeLine(params === undefined ? { method } : { method, params })
      } catch {
        // Fire-and-forget; the next request surfaces a dead child.
      }
    },
    respond: (id, result) => writeResponse({ id, result }),
    respondWithError: (id, code, message) => writeResponse({ id, error: { code, message } }),
    close: async () => {
      if (exited) {
        return true
      }
      closing = true
      handlers.onClose?.(terminalError ?? new Error('codex app-server connection closed'))
      // Why stdin EOF first: Codex flushes its rollout on a clean shutdown; the kill is the backstop.
      child.stdin.end()
      const grace = setTimeout(() => killCodexAppServerProcessTree(child), CLOSE_GRACE_MS)
      await exitedPromise
      clearTimeout(grace)
      dispatcher.failPending(new Error('codex app-server connection closed'))
      return true
    }
  }

  try {
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', () => resolve())
      child.once('error', reject)
    })
    if (child.pid !== undefined) {
      await handlers.onSpawned?.(child.pid)
    }
    await initializeCodexAppServerConnection(connection, HANDSHAKE_TIMEOUT_MS)
  } catch (error) {
    killCodexAppServerProcessTree(child)
    throw terminalError ?? (error instanceof Error ? error : new Error(String(error)))
  }
  return connection
}

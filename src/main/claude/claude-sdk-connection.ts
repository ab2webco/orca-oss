import type { Options, query as sdkQuery, SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { createClaudeSdkProcessSpawn } from './claude-sdk-process-spawn'
import { ClaudeSdkUserMessageQueue } from './claude-sdk-user-message-queue'

const CLOSE_GRACE_MS = 5_000

export type ClaudeSdkConnectionEnd = { kind: 'closed' } | { kind: 'failed'; message: string }

export type ClaudeSdkConnectionLaunch = {
  cwd: string
  /** Already run as the pane's account (claudeSdkLaunchEnv). */
  env: Record<string, string>
  /** The user's own CLI; the SDK's bundled ones are not installed. */
  pathToClaudeCodeExecutable: string
  options?: Omit<
    Options,
    'cwd' | 'env' | 'pathToClaudeCodeExecutable' | 'spawnClaudeCodeProcess' | 'mcpServersDelivery'
  >
}

export type ClaudeSdkConnection = {
  /** Sends a user turn; the CLI expands a leading `/` as a command. */
  send: (text: string) => void
  /** Ends stdin so the CLI exits on its own, and stops it after a grace period if it does not. */
  close: () => Promise<ClaudeSdkConnectionEnd>
  readonly ended: Promise<ClaudeSdkConnectionEnd>
}

type ClaudeSdkModule = { query: typeof sdkQuery }

let sdkModule: Promise<ClaudeSdkModule> | null = null

// Why lazy: the SDK is large and only structured sessions need it, never app startup.
function loadClaudeSdk(): Promise<ClaudeSdkModule> {
  sdkModule ??= import('@anthropic-ai/claude-agent-sdk')
  return sdkModule
}

export async function openClaudeSdkConnection(
  launch: ClaudeSdkConnectionLaunch,
  handlers: { onMessage: (message: SDKMessage) => void },
  deps: { loadSdk?: () => Promise<ClaudeSdkModule>; closeGraceMs?: number } = {}
): Promise<ClaudeSdkConnection> {
  const { query } = await (deps.loadSdk ?? loadClaudeSdk)()
  const spawner = createClaudeSdkProcessSpawn()
  const inbox = new ClaudeSdkUserMessageQueue()
  const session = query({
    prompt: inbox.messages(),
    options: {
      ...launch.options,
      cwd: launch.cwd,
      env: launch.env,
      pathToClaudeCodeExecutable: launch.pathToClaudeCodeExecutable,
      spawnClaudeCodeProcess: spawner.spawn,
      // Why: over stdin, server env and headers stay off argv, which a Windows .cmd shim refuses.
      mcpServersDelivery: 'initialize'
    }
  })
  const ended = (async (): Promise<ClaudeSdkConnectionEnd> => {
    try {
      for await (const message of session) {
        handlers.onMessage(message)
      }
      return { kind: 'closed' }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      const stderr = spawner.stderrTail().trim()
      return { kind: 'failed', message: stderr ? `${reason}\n${stderr}` : reason }
    }
  })()
  return {
    send: (text) =>
      inbox.push({
        type: 'user',
        message: { role: 'user', content: text },
        parent_tool_use_id: null
      }),
    close: async () => {
      inbox.end()
      let timer: NodeJS.Timeout | undefined
      const graceOver = new Promise<'grace-over'>((resolve) => {
        timer = setTimeout(() => resolve('grace-over'), deps.closeGraceMs ?? CLOSE_GRACE_MS)
      })
      if ((await Promise.race([ended, graceOver])) === 'grace-over') {
        session.close()
      }
      clearTimeout(timer)
      return ended
    },
    ended
  }
}

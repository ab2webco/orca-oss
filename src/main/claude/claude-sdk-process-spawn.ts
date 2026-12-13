import {
  spawn as nodeSpawn,
  type ChildProcessWithoutNullStreams,
  type SpawnOptionsWithStdioTuple,
  type StdioPipe
} from 'node:child_process'
import type { SpawnedProcess, SpawnOptions } from '@anthropic-ai/claude-agent-sdk'
import { getSpawnArgsForWindows } from '../../shared/windows-batch-spawn'

const STDERR_TAIL_CHARS = 8192

type PipedSpawnOptions = SpawnOptionsWithStdioTuple<StdioPipe, StdioPipe, StdioPipe>

export type ClaudeSdkSpawner = (
  command: string,
  args: readonly string[],
  options: PipedSpawnOptions
) => ChildProcessWithoutNullStreams

export type ClaudeSdkProcessSpawn = {
  /** The SDK's `spawnClaudeCodeProcess` hook. */
  spawn: (options: SpawnOptions) => SpawnedProcess
  /** The end of what the CLI wrote to stderr, for a launch failure's message. */
  stderrTail: () => string
}

function definedEnv(env: SpawnOptions['env']): Record<string, string> {
  const next: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) {
      next[key] = value
    }
  }
  return next
}

/** Orca starts the CLI itself, so a Windows `.cmd` shim goes through cmd.exe with checked argv. */
export function createClaudeSdkProcessSpawn(
  deps: {
    spawnImpl?: ClaudeSdkSpawner
    onStderr?: (chunk: string) => void
  } = {}
): ClaudeSdkProcessSpawn {
  const spawnImpl =
    deps.spawnImpl ?? ((command, args, options) => nodeSpawn(command, args, options))
  let tail = ''
  return {
    spawn: (options) => {
      const { spawnCmd, spawnArgs } = getSpawnArgsForWindows(options.command, options.args)
      const child = spawnImpl(spawnCmd, spawnArgs, {
        cwd: options.cwd,
        env: definedEnv(options.env),
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        // Why: the SDK aborts this signal only after its stdin-EOF grace, so the CLI shuts down first.
        signal: options.signal
      })
      // Why: the SDK drains stderr only for its own spawn; a full pipe would stall the CLI.
      child.stderr.setEncoding('utf8')
      child.stderr.on('data', (chunk: string) => {
        tail = (tail + chunk).slice(-STDERR_TAIL_CHARS)
        deps.onStderr?.(chunk)
      })
      return child
    },
    stderrTail: () => tail
  }
}

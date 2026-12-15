// The world the context steward's tests run in: a session whose usage, compactions and store they read.
import { mock } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

export const TURN = {
  reason: 'answer',
  answer: 'ok',
  durationMs: 1,
  isAborted: false,
  turnId: 't1'
} as const
export const WORKER_DONE =
  'orca orchestration send --from term_1 --type worker_done --subject done --task-id task_1'
const STATE = {
  config: {},
  sources: {},
  warnings: [],
  worktree: {
    id: 'w1',
    path: '/w',
    branch: 'b',
    displayName: 'Herrero · ORCA-7 Fix it'
  },
  agents: [],
  review: null,
  workItem: null,
  role: 'member'
}

export type World = {
  role?: string
  /** Set for a session Orca launched in one of its panes. */
  paneKey?: string
  /** The session ran `orca game lead`. */
  isLead?: boolean
  /** The context the session reports, by call: the last value repeats. */
  tokens: number[]
  window?: number
  /** The window Claude Code compacts against (a settings window), when smaller than the model's. */
  compactWindow?: number
  /** What every tool call answers, as a backgrounded Bash call's `backgroundTaskId`. */
  toolResult?: Record<string, unknown>
  /** What each compaction was asked to keep; the kit leaves the engine's own fields out. */
  compacts: { instructions?: string }[]
  statuses: (string | undefined)[]
  memory: Record<string, unknown>
  /** Set to refuse every compaction, as a headless session's engine does. */
  refuse?: string
}

export const worldOf = (tokens: number[], role = 'member'): World => ({
  role,
  tokens,
  compacts: [],
  statuses: [],
  memory: {}
})

export const start = async ($: Engine, on: On, world: World) => {
  const clock = mock.clock(on)
  const vars: Record<string, string | undefined> = {
    ORCA_GAME_CLI: '/opt/orca/bin/orca',
    ORCA_GAME_ROLE: world.role,
    ORCA_PANE_KEY: world.paneKey
  }
  if (world.isLead === true) {
    world.memory['lead-started-sessions'] = ['s1']
  }
  let usageCalls = 0
  on('env.get', (_$, e) => ({ value: vars[e.name] }))
  on('env.set', (_$, e) => {
    vars[e.name] = e.value
    return { value: {} }
  })
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/w' }))
  on('session.root', () => ({ value: '/w' }))
  on('session.id', () => ({ value: 's1' }))
  on('store.get', (_$, e) => ({ value: world.memory[e.key] }))
  on('store.set', (_$, e) => {
    world.memory[e.key] = e.value
    return { value: undefined }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('ui.status', (_$, e) => {
    world.statuses.push(Reflect.get(e, 'text') as string | undefined)
    return { value: undefined }
  })
  on('ui.render', () => ({ type: 'Text', props: {}, children: [] }) as never)
  on('turn.complete', () => ({ text: 'ok' }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('session.usage', () => {
    const tokens = world.tokens[Math.min(usageCalls, world.tokens.length - 1)]
    usageCalls += 1
    return {
      value: {
        startedAt: 0,
        context: {
          tokens,
          window: world.window ?? 1_000_000,
          ...(world.compactWindow === undefined
            ? {}
            : { breakdown: { rawMaxTokens: world.compactWindow } })
        },
        rateLimits: []
      }
    } as never
  })
  on('session.compact', (_$, e) => {
    world.compacts.push(e.instructions ? { instructions: e.instructions } : {})
    if (world.refuse !== undefined) {
      return { skip: world.refuse }
    }
    return {
      messages: [{ role: 'user', text: 'summary', toolUses: [] }],
      tokensBefore: 200_000,
      tokensAfter: 14_000
    } as never
  })
  on('tool.call', () => ({ result: world.toolResult ?? {}, text: '' }) as never)
  on('process.run', () => ({
    value: {
      exitCode: 0,
      stdout: JSON.stringify(STATE),
      stderr: '',
      isStdoutTruncated: false,
      isStderrTruncated: false
    }
  }))
  await $.session.start({
    surface: 'terminal',
    isInteractive: true,
    cwd: '/w'
  })
  await clock.settle()
  return clock
}

export const bash = ($: Engine, command: string, agentId?: string) =>
  $.tool.call({
    tool: 'Bash',
    command,
    ...(agentId ? { agentId } : {})
  } as never)

export const turnEnd = async (
  $: Engine,
  clock: { advance: (ms: number) => Promise<void> },
  extra = {}
) => {
  await $.turn.complete({ ...TURN, ...extra } as never)
  await clock.advance(2000)
}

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
  /** Haiku's replies, in order, the last repeating; null answers no verdict (an API error). */
  haiku?: (string | null)[]
  /** Every prompt Haiku was asked. */
  asked: string[]
  /** Every prompt that entered. */
  submitted: string[]
  /** The cache TTL the session's env names. */
  ttl?: '5m' | '1h'
  /** The lead's effort plan for the member; absent, `orca game plan` names none. */
  plan?: unknown[]
}

const planOf = (phases: unknown[] | undefined) =>
  phases === undefined ? null : { source: 'lead', kind: null, phases }

export const verdict = (decision: 'compact' | 'wait', why = 'the task is done', keep = 'the PR') =>
  JSON.stringify({ decision, why, keep })

export const worldOf = (tokens: number[], role = 'member'): World => ({
  role,
  tokens,
  compacts: [],
  statuses: [],
  memory: {},
  asked: [],
  submitted: []
})

export const start = async ($: Engine, on: On, world: World) => {
  const clock = mock.clock(on)
  const vars: Record<string, string | undefined> = {
    ORCA_GAME_CLI: '/opt/orca/bin/orca',
    ORCA_GAME_ROLE: world.role,
    ORCA_PANE_KEY: world.paneKey,
    CLAUDE_CODE_PROMPT_CACHE_TTL: world.ttl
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
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('prompt.submit', (_$, e) => {
    world.submitted.push(e.text)
    return { text: e.text } as never
  })
  on('model.complete', (_$, e) => {
    const replies = world.haiku ?? [null]
    const text = replies[Math.min(world.asked.length, replies.length - 1)] ?? null
    world.asked.push(String(e.prompt))
    return {
      value:
        text === null
          ? { isAnswered: false, reason: 'api-error', usage: {} }
          : { isAnswered: true, text, usage: { input_tokens: 900, output_tokens: 40 } }
    } as never
  })
  on('turn.step', async function* (_$, e) {
    yield* []
    return {
      turnId: e.turnId,
      index: e.index,
      answer: '',
      toolUses: [],
      stopReason: 'end_turn',
      usage: null
    } as never
  })
  on('tool.call', () => ({ result: world.toolResult ?? {}, text: '' }) as never)
  on('process.run', (_$, e) => ({
    value: {
      exitCode: 0,
      stdout: JSON.stringify(
        e.argv.includes('plan')
          ? {
              id: 'p',
              ok: true,
              result: { ticket: 'ORCA-7', known: true, plan: planOf(world.plan) }
            }
          : STATE
      ),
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

/** The person sends a prompt: the cold-cache check runs before the turn starts. */
export const submit = ($: Engine, text = 'go on') =>
  $.prompt.submit({ text, origin: { kind: 'user' } } as never)

/** Moves the clock a minute at a time, since the mod's own polls tick inside a long advance. */
export const wait = async (clock: { advance: (ms: number) => Promise<void> }, ms: number) => {
  for (let left = ms; left > 0; left -= 60_000) {
    await clock.advance(Math.min(left, 60_000))
  }
}

export const turnStart = ($: Engine) => $.turn.start({ text: 'go', turnId: 't2' } as never)

export const turnEnd = async (
  $: Engine,
  clock: { advance: (ms: number) => Promise<void> },
  extra = {}
) => {
  await $.turn.complete({ ...TURN, ...extra } as never)
  await clock.advance(2000)
}

/** One main-loop request; the steward reads the lead's plan at the first. */
export const step = async ($: Engine) => {
  const stream = $.turn.step({
    turnId: 't2',
    index: 0,
    messageCount: 1,
    model: 'claude-opus-5-5',
    effort: 'high'
  } as never)
  for await (const _chunk of stream) {
    // drain
  }
  await stream.result
}

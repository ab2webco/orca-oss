import type { EngineInterface } from 'claude-code'

import { cliInvocationOf } from './cli-invocation'
import { viewOf } from './fleet-sync'
import { gameLeadWatchArgvOf } from './game-config'
import { isLeadStarted } from './lead-started'
import {
  deliveryTextOf,
  leadWatchFailedPromptOf,
  LINES_PER_PROMPT,
  watchLinesOf
} from './lead-watch-lines'
import { quest } from './quest-state'

/**
 * The lead's watch, run by the mod: `game watch --lead` for the session's life, each `alert` and
 * `report` line submitted to the lead as a prompt, only while it is idle at an empty prompt (ORCA-1338).
 */

const BURST_MS = 2000
const DRAFT_RECHECK_MS = 15_000
const RESUBMIT_MS = 30_000
const RESTART_MS = 5000
// Why: a CLI without `--lead` or a bad ORCA_GAME_CLI ends at once; a real watch runs until Orca closes.
const LIVED_MS = 10_000
const WHY_MAX = 300

type Watch = { isStopped: boolean; child?: AsyncGenerator<unknown, unknown> }

// Module state: one watch per session, and a reload starts it again with nothing pending.
let watch: Watch | undefined
let hasGivenUp = false
let isTurnRunning = false
let isDeliveryArmed = false
let isSubmitting = false
let pending: string[] = []
let failure: string | undefined

/** Whether the mod runs the lead's watch now, so a second one the lead arms is refused. */
export const isLeadWatchRunning = (): boolean => watch !== undefined

export function noteLeadWatchTurnStart(): void {
  isTurnRunning = true
}

export function noteLeadWatchTurnEnd($: EngineInterface): void {
  isTurnRunning = false
  deliverSoon($, BURST_MS)
}

// Why on the clock: the engine refuses a prompt submitted from inside a hook the turn waits on.
function deliverSoon($: EngineInterface, ms: number): void {
  if (isDeliveryArmed) {
    return
  }
  isDeliveryArmed = true
  $.clock.after(ms, () => {
    isDeliveryArmed = false
    void deliver($).catch(() => undefined)
  })
}

async function deliver($: EngineInterface): Promise<void> {
  if (isSubmitting || isTurnRunning || (pending.length === 0 && failure === undefined)) {
    return
  }
  // Why: never start a turn over what the person is typing; turn.complete delivers after a turn.
  const box = await $.prompt.read().catch(() => ({ text: '' }))
  if (box.text.trim() !== '') {
    deliverSoon($, DRAFT_RECHECK_MS)
    return
  }
  if (isTurnRunning) {
    return
  }
  const lines = pending.slice(0, LINES_PER_PROMPT)
  const note = failure
  pending = pending.slice(lines.length)
  failure = undefined
  isSubmitting = true
  const result = await $.prompt.submit({ text: deliveryTextOf(lines, note) }).catch(() => undefined)
  isSubmitting = false
  if (result === undefined || result.drop !== undefined) {
    pending = [...lines, ...pending]
    failure ??= note
    deliverSoon($, RESUBMIT_MS)
    return
  }
  if (pending.length > 0) {
    deliverSoon($, BURST_MS)
  }
}

function sleep($: EngineInterface, ms: number): Promise<void> {
  return new Promise((resolve) => {
    $.clock.after(ms, resolve)
  })
}

async function runWatch($: EngineInterface, own: Watch): Promise<void> {
  while (!own.isStopped) {
    const cli = await $.env.get('ORCA_GAME_CLI').catch(() => undefined)
    const argv = gameLeadWatchArgvOf(cli)
    const comspec = await $.env.get('ComSpec').catch(() => undefined)
    const invocation = argv === undefined ? undefined : cliInvocationOf(argv, comspec)
    if (invocation === undefined) {
      return
    }
    const startedAt = await $.clock.now()
    let rest = ''
    let stderr = ''
    try {
      const child = $.process.spawn({ argv: invocation.argv, env: invocation.env })
      own.child = child
      for await (const piece of child) {
        if (own.isStopped) {
          break
        }
        if (piece.stream !== 'stdout') {
          stderr = `${stderr}${piece.text}`.slice(-WHY_MAX * 4)
          continue
        }
        const read = watchLinesOf(rest, piece.text)
        rest = read.rest
        if (read.lines.length > 0) {
          pending.push(...read.lines)
          deliverSoon($, BURST_MS)
        }
      }
    } catch {
      // Falls through: the CLI could not start, Orca closed it, or the module is unloading.
    }
    if (own.isStopped) {
      return
    }
    if ((await $.clock.now()) - startedAt < LIVED_MS) {
      // Why give up: the lead must arm its own watch, and a mod retrying would split its reports.
      hasGivenUp = true
      failure = deliveryFailureOf(argv?.[0] ?? 'orca', stderr)
      deliverSoon($, 0)
      return
    }
    await sleep($, RESTART_MS)
  }
}

const deliveryFailureOf = (cli: string, stderr: string): string => {
  const why =
    stderr
      .trim()
      .split('\n')
      .find((line) => line.trim() !== '') ?? ''
  return leadWatchFailedPromptOf(cli, why.trim().slice(0, WHY_MAX))
}

function stopLeadWatch(): void {
  if (watch === undefined) {
    return
  }
  watch.isStopped = true
  void watch.child?.return(undefined).catch(() => undefined)
  watch = undefined
  pending = []
}

/** Runs the lead's watch while this session is the project's lead, and stops it once it is not. */
export async function syncLeadWatch($: EngineInterface): Promise<void> {
  if (quest.isDemo) {
    return
  }
  const isLead = await isLeadStarted($)
  const { state } = await viewOf($)
  if (!isLead || (state !== null && (state.role !== 'lead' || state.leadElsewhere !== undefined))) {
    stopLeadWatch()
    return
  }
  // Why wait for a state: an unread fleet cannot say another pane leads.
  if (state === null || watch !== undefined || hasGivenUp) {
    return
  }
  const own: Watch = { isStopped: false }
  watch = own
  void runWatch($, own)
    .catch(() => undefined)
    .finally(() => {
      if (watch === own) {
        watch = undefined
      }
    })
}

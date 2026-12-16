import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import { cliInvocationOf } from './cli-invocation'
import { viewOf } from './fleet-sync'
import { gameLeadWatchArgvOf } from './game-config'
import { gameStrings } from './game-strings'
import { isLeadStarted } from './lead-started'
import {
  answeredWithin,
  noteLeadWatchHoldReason,
  noteLeadWatchPending,
  promptBoxHoldOf
} from './lead-watch-hold'
import { bumpLive } from './live-turn'
import {
  deliveryTextOf,
  leadWatchFailedPromptOf,
  leadWatchDeliveryOf,
  leadWatchStalledAlertOf,
  LEAD_WATCH_RUN_BY_MOD,
  LINES_PER_PROMPT,
  WATCH_TICKS_ENV,
  watchLinesOf
} from './lead-watch-lines'
import { contextBeforeTurn } from './steward-context'

/**
 * The lead's watch, run by the mod: `game watch --lead` for the session's life, each `alert` and
 * `report` line submitted to the lead as a prompt while it is idle at an empty prompt (ORCA-1338), or
 * after a few minutes held behind a draft or an unanswered engine call (ORCA-1762).
 */

const BURST_MS = 2000
const DRAFT_RECHECK_MS = 15_000
const RESUBMIT_MS = 30_000
const RESTART_MS = 5000
// Why: a CLI without `--lead` or a bad ORCA_GAME_CLI ends at once; a real watch runs until Orca closes.
const LIVED_MS = 10_000
const WHY_MAX = 300
// Why 90 s: a ticking CLI prints at least every ~60 s (a 30 s wait, its socket cut at 60 s), so this is a dead watch.
const STALL_MS = 90_000

type Watch = {
  isStopped: boolean
  child?: AsyncGenerator<unknown, unknown>
  /** When the watch last printed anything, or started. */
  heardAt: number
  isTicked: boolean
}

// Why session state: the host acked each line once the CLI printed it, so a stop or a reload must keep it.
const pendingLines = atom({ plugin: 'orca-game', key: 'leadWatchPending' } as const, [] as string[])

// Module state: one watch per session; a reload starts it again and delivers what is still pending.
let watch: Watch | undefined
let hasGivenUp = false
let isTurnRunning = false
let isDeliveryArmed = false
let isSubmitting = false
let failure: string | undefined
// Why module state: a reload is a fresh mod, so the lead reads the preamble again then.
let isPreambleTold = false
// A count line whose lines already sit in the conversation but whose prompt did not enter (ORCA-1696).
let owedText: string | undefined
// Why module state: once a watch here ticked, a new one that never prints is as dead as a silent one (ORCA-1750).
let isTickingCli = false
// One alert per run of stalls: a watch that ticks again ends the run.
let isStallTold = false

/** Whether the mod runs the lead's watch now, so a second one the lead arms is refused. */
export const isLeadWatchRunning = (): boolean => watch !== undefined

/** `game lead`'s answer, with a note that the mod runs the watch when it does, so the lead arms none (ORCA-1749). */
export const withLeadWatchNote = <
  T extends { deny?: string; isError?: true; context?: readonly string[] }
>(
  answered: T
): T =>
  watch === undefined || answered.deny !== undefined || answered.isError === true
    ? answered
    : { ...answered, context: [...(answered.context ?? []), LEAD_WATCH_RUN_BY_MOD] }

/** After a compaction the summary may have lost the preamble, so the next delivery carries it again. */
export function noteLeadWatchCompacted(): void {
  isPreambleTold = false
}

export function noteLeadWatchTurnStart(): void {
  isTurnRunning = true
  noteLeadWatchHoldReason('turn')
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

async function pendingOf($: EngineInterface): Promise<string[]> {
  return read($, pendingLines).catch((): string[] => [])
}

async function deliver($: EngineInterface): Promise<void> {
  // Why only while it runs: a stopped watch may mean another pane leads; its restart delivers these.
  if (isSubmitting || isTurnRunning || (watch === undefined && failure === undefined)) {
    return
  }
  if ((await pendingOf($)).length === 0 && failure === undefined && owedText === undefined) {
    return
  }
  // Why: never start a turn over what the person is typing, for a few minutes; turn.complete delivers after a turn.
  const box = await promptBoxHoldOf($, async () => (await pendingOf($)).length)
  if (box.isHeld) {
    void bumpLive($)
    deliverSoon($, DRAFT_RECHECK_MS)
    return
  }
  if (isTurnRunning) {
    return
  }
  isSubmitting = true
  // Why first: the mod submits these lines itself, so its own prompt hook never sees them (ORCA-1768).
  const isDone = await contextBeforeTurn($)
    .catch(() => undefined)
    .then(() => (owedText === undefined ? deliverLines($, box.overdue) : submitOwed($)))
    .catch(() => false)
    .finally(() => {
      isSubmitting = false
    })
  if (!isDone) {
    deliverSoon($, RESUBMIT_MS)
    return
  }
  if ((await pendingOf($)).length > 0) {
    deliverSoon($, BURST_MS)
  }
}

async function submitOwed($: EngineInterface): Promise<boolean> {
  const result = await answeredWithin(
    $,
    $.prompt.submit({ text: owedText ?? '' }).catch(() => undefined)
  )
  if (result === undefined || result.drop !== undefined) {
    return false
  }
  owedText = undefined
  return true
}

async function deliverLines($: EngineInterface, overdue?: string): Promise<boolean> {
  const note = failure
  const take = note === undefined ? LINES_PER_PROMPT : Infinity
  let lines: string[] = []
  let left = 0
  await update($, pendingLines, (all) => {
    lines = all.slice(0, take)
    left = all.length - lines.length
    return all.slice(lines.length)
  })
  noteLeadWatchPending(left, await $.clock.now())
  void bumpLive($)
  if (overdue !== undefined) {
    lines = [overdue, ...lines]
  }
  failure = undefined
  // Why a hidden row: the person sees one count line, as a tool call's row, while the model reads every line.
  const delivery =
    note === undefined
      ? leadWatchDeliveryOf(lines, !isPreambleTold, gameStrings().text.leadWatchNotices)
      : undefined
  // Why a deadline: a row Claude Code never answers must not hold the lines; they go in the prompt instead.
  const appended =
    delivery === undefined
      ? undefined
      : await answeredWithin(
          $,
          $.session
            .append({
              message: { type: 'user', content: [{ type: 'text', text: delivery.hidden }] }
            })
            .catch(() => undefined)
        )
  const isHidden = appended !== undefined && appended.deny === undefined
  const text =
    isHidden && delivery !== undefined
      ? delivery.text
      : deliveryTextOf(lines, note, !isPreambleTold)
  const result = await answeredWithin(
    $,
    $.prompt.submit({ text }).catch(() => undefined)
  )
  if (result === undefined || result.drop !== undefined) {
    if (isHidden) {
      // Why not restore: the model already holds these lines; only the turn that acts on them is owed.
      owedText = text
      isPreambleTold = true
      return false
    }
    const kept = overdue === undefined ? lines : lines.slice(1)
    await update($, pendingLines, (all) => [...kept, ...all]).catch(() => undefined)
    noteLeadWatchPending(left + kept.length, await $.clock.now())
    failure ??= note
    return false
  }
  isPreambleTold = true
  return true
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
    own.heardAt = startedAt
    let rest = ''
    let stderr = ''
    try {
      const child = $.process.spawn({
        argv: invocation.argv,
        env: { ...invocation.env, [WATCH_TICKS_ENV]: '1' }
      })
      own.child = child
      for await (const piece of child) {
        if (own.isStopped) {
          break
        }
        own.heardAt = await $.clock.now()
        if (piece.stream !== 'stdout') {
          stderr = `${stderr}${piece.text}`.slice(-WHY_MAX * 4)
          continue
        }
        const read = watchLinesOf(rest, piece.text)
        rest = read.rest
        if (read.isTicked) {
          own.isTicked = true
          isTickingCli = true
          isStallTold = false
        }
        if (read.lines.length > 0) {
          const lines = read.lines
          let count = 0
          await update($, pendingLines, (all) => {
            count = all.length + lines.length
            return [...all, ...lines]
          }).catch(() => undefined)
          noteLeadWatchPending(count, own.heardAt)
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
      // Why not deliverSoon: the lead has no watch now, so this must not wait behind a burst timer.
      $.clock.after(0, () => void deliver($).catch(() => undefined))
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
}

/** Ends a watch that ticked and then went silent, and queues the alert that says so (ORCA-1750). */
async function endStalledWatch($: EngineInterface): Promise<void> {
  const held = watch
  if (held === undefined || !(held.isTicked || isTickingCli)) {
    return
  }
  const silentMs = (await $.clock.now()) - held.heardAt
  if (silentMs <= STALL_MS || watch !== held) {
    return
  }
  stopLeadWatch()
  if (!isStallTold) {
    isStallTold = true
    const alert = leadWatchStalledAlertOf(Math.round(silentMs / 1000))
    await update($, pendingLines, (all) => [...all, alert]).catch(() => undefined)
  }
}

/** Runs the lead's watch while this session is the project's lead, and stops it once it is not. */
export async function syncLeadWatch($: EngineInterface): Promise<void> {
  const isLead = await isLeadStarted($)
  const { state } = await viewOf($)
  if (!isLead || (state !== null && (state.role !== 'lead' || state.leadElsewhere !== undefined))) {
    stopLeadWatch()
    return
  }
  await endStalledWatch($)
  // Why wait for a state: an unread fleet cannot say another pane leads.
  if (state === null || watch !== undefined || hasGivenUp) {
    return
  }
  const own: Watch = { isStopped: false, heardAt: await $.clock.now(), isTicked: false }
  watch = own
  deliverSoon($, BURST_MS)
  void runWatch($, own)
    .catch(() => undefined)
    .finally(() => {
      if (watch === own) {
        watch = undefined
      }
    })
}

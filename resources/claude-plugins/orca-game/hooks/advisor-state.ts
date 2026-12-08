import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { AdvisorLog, AdvisorLogEntry } from '../types'
import { advisorDecisionsOf, type AdvisorDecision, type AdvisorSeen } from './advisor-decisions'
import { advisorOf, type Advisor } from './allies'

// Jev's advisor in this pane: what it last published and the decisions it brought.

const JEV_ADVISOR = { plugin: 'orca-jev-mod-skills', key: 'advisor' } as const
export const ADVISOR_LOG_MAX = 5

const EMPTY: AdvisorLog = { decisions: [] }
const advisorLog = atom({ plugin: 'orca-game', key: 'advisor' } as const, EMPTY)

type AdvisorRuntime = { advisor: Advisor | null; seen: AdvisorSeen | null }

// Module state: a hot reload starts it over, and the next value Jev writes is where things stand.
const runtime: AdvisorRuntime = { advisor: null, seen: null }

/** Notes Jev's latest value; the decisions it brings, the first value's included, go to the log. */
export function observeAdvisor(value: unknown): AdvisorDecision[] {
  const advisor = advisorOf(value)
  runtime.advisor = advisor
  if (advisor === null) {
    // Why forget: a Jev that comes back starts from where it stands, not with a burst of decisions.
    runtime.seen = null
    return []
  }
  const next = advisorDecisionsOf(runtime.seen, advisor)
  runtime.seen = next.seen
  return next.decisions
}

/** Jev's value as this pane reads it; a drawing that calls this redraws on Jev's writes. */
export async function readJevAdvisor($: EngineInterface): Promise<Advisor | null> {
  const held = await $.state.get(JEV_ADVISOR).catch(() => ({ value: undefined }))
  const advisor = advisorOf(held.value)
  // Why only the first value: a drawing may read a value older than the write already logged.
  if (advisor === null || runtime.seen === null) {
    observeAdvisor(held.value)
  }
  runtime.advisor = advisor
  return advisor
}

export const advisorNow = (): Advisor | null => runtime.advisor

const entryOf = (decision: AdvisorDecision, at: number): AdvisorLogEntry => ({ ...decision, at })

export async function logDecisions(
  $: EngineInterface,
  decisions: readonly AdvisorDecision[],
  at: number
): Promise<void> {
  if (decisions.length === 0) {
    return
  }
  await update($, advisorLog, (held) => {
    const fresh = decisions.map((one) => entryOf(one, at))
    const keys = new Set(fresh.map((one) => one.key))
    const kept = (held?.decisions ?? []).filter((one) => !keys.has(one.key))
    return { decisions: [...kept, ...fresh].slice(-ADVISOR_LOG_MAX) }
  }).catch(() => undefined)
}

export async function advisorLogOf($: EngineInterface): Promise<AdvisorLog> {
  return read($, advisorLog).catch(() => EMPTY)
}

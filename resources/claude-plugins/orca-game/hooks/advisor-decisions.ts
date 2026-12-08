import type { Advisor, AdvisorAgent } from './allies'
import type { AdvisorGesture } from './scenes/index'

// Which of Jev's subagent and main-model changes are new decisions for the Team panel, never a redraw.

/** One decision for the Panel: a subagent's, or the main conversation's when `id` is null. */
export type AdvisorDecision = {
  key: string
  id: string | null
  title: string | null
  model: string | null
  effort: string | number | null
  verdict: string
  gesture: AdvisorGesture | null
}

/** What was already logged, kept across values; a value whose keys are all here brings nothing. */
export type AdvisorSeen = { keys: ReadonlySet<string>; main: string }

// Why bounded: a long session must not grow it forever; the oldest keys are long gone from Jev.
const SEEN_MAX = 256

const WHY_GESTURES: Readonly<Record<string, AdvisorGesture>> = {
  lowered: 'lowered',
  raised: 'raised',
  chosen: 'approved',
  same: 'approved',
  explicit: 'approved',
  inherited: 'approved',
  'kept-unsure': 'unsure',
  measuring: 'unsure'
}

export const CI_GESTURES = {
  watching: 'ciRunning',
  success: 'ciPassed',
  failure: 'ciFailed'
} as const satisfies Readonly<Record<Advisor['ci'][number]['status'], AdvisorGesture>>

const effortText = (effort: string | number | null): string =>
  effort === null ? '' : String(effort)

const modelEffortOf = (model: string | null, effort: string | number | null): string =>
  [model ?? '', effortText(effort)].filter((one) => one !== '').join('·')

const agentKeyOf = (agent: AdvisorAgent): string =>
  [agent.id, agent.why, agent.model, agent.effort].map(String).join('|')

export const decisionOf = (agent: AdvisorAgent): AdvisorDecision => ({
  key: agentKeyOf(agent),
  id: agent.id,
  title: agent.title,
  model: agent.model,
  effort: agent.effort,
  verdict: agent.verdict,
  gesture: agent.why === null ? null : (WHY_GESTURES[agent.why] ?? null)
})

export function advisorDecisionsOf(
  seen: AdvisorSeen | null,
  advisor: Advisor
): { seen: AdvisorSeen; decisions: AdvisorDecision[] } {
  const main = modelEffortOf(advisor.model, advisor.effort)
  const agents = advisor.subagents.map((agent) => ({ agent, key: agentKeyOf(agent) }))
  const keys = new Set([...(seen?.keys ?? []), ...agents.map((one) => one.key)].slice(-SEEN_MAX))
  if (seen === null) {
    return { seen: { keys, main }, decisions: advisor.subagents.map(decisionOf) }
  }
  const freshAgents = agents.filter((one) => !seen.keys.has(one.key)).map((one) => one.agent)
  // Why: a fresh subagent on the new model is the decision; a main row beside it names the wrong agent.
  const isMainNew =
    main !== seen.main &&
    main !== '' &&
    !freshAgents.some((agent) => agent.model !== null && agent.model === advisor.model)
  const decisions: AdvisorDecision[] = [
    ...(isMainNew
      ? [
          {
            key: `main|${main}`,
            id: null,
            title: null,
            model: advisor.model,
            effort: advisor.effort,
            verdict: '',
            gesture: 'approved' as const
          }
        ]
      : []),
    ...freshAgents.map(decisionOf)
  ]
  return { seen: { keys, main }, decisions }
}

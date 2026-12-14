import { MOBILE_TEAM_CONTROL_RUNTIME_CAPABILITY } from '../../../src/shared/protocol-version'
import { readHostOwnerQuestions } from '../game-inbox/game-owner-questions-rpc'
import { hostAskCountOf, hostLeadEntriesOf, hostNeedsYouOf } from '../host-team/host-team-model'
import { readLeadGameState } from '../team-drawer/team-drawer-rpc'
import type { RpcClient } from '../transport/rpc-client'
import {
  hostLeadCallersOf,
  hostLeadProjectsOf,
  hostTeamLineOf,
  type HostLeadCaller,
  type HostTeamLine
} from './host-team-line'

/** `project` is the repo name game.leads gives the lead; null from an older CLI. */
export type HostLeadState = { caller: HostLeadCaller; project: string | null; state: unknown }

/** `unsupported`: the host predates the phone's Team, so it cannot list its leads. */
export type HostLeadsRead = { status: 'unsupported' } | { status: 'ok'; leads: HostLeadState[] }

/** Each live lead with its game.state; throws when the host refuses the list, so the screen can say so. */
export async function readHostLeads(
  client: RpcClient,
  capabilities: readonly string[]
): Promise<HostLeadsRead> {
  // Why: an older host refuses game.leads at dispatch, so the phone asks only when it advertises the team.
  if (!capabilities.includes(MOBILE_TEAM_CONTROL_RUNTIME_CAPABILITY)) {
    return { status: 'unsupported' }
  }
  const leads = await client.sendRequest('game.leads')
  if (!leads.ok) {
    throw new Error(leads.error?.message ?? 'The host did not list its leads.')
  }
  const projects = hostLeadProjectsOf(leads.result)
  const read = await Promise.all(
    hostLeadCallersOf(leads.result).map((caller) =>
      readLeadGameState(client, caller)
        .then((one) => {
          const project = projects.get(caller.paneKey) ?? null
          return one.status === 'ok' ? { caller, project, state: one.state } : null
        })
        .catch(() => null)
    )
  )
  return { status: 'ok', leads: read.filter((one) => one !== null) }
}

/** Each live lead's game.state on a host; null when the host cannot say, so callers draw nothing. */
export async function readHostLeadStates(
  client: RpcClient,
  capabilities: readonly string[]
): Promise<unknown[] | null> {
  const read = await readHostLeads(client, capabilities).catch(() => null)
  return read?.status === 'ok' ? read.leads.map((one) => one.state) : null
}

/** A host's team counts across its live leads; null when the host cannot say, so its card keeps no line. */
export async function readHostTeamLine(
  client: RpcClient,
  capabilities: readonly string[]
): Promise<HostTeamLine | null> {
  const read = await readHostLeads(client, capabilities).catch(() => null)
  if (read?.status !== 'ok') {
    return null
  }
  const line = hostTeamLineOf(read.leads.map((one) => one.state))
  const questions = await readHostOwnerQuestions(client).catch(() => null)
  if (!line || questions?.status !== 'ok') {
    return line
  }
  // Why: one count everywhere, the Team badge's: each open question plus each waiting member without one.
  const entries = hostLeadEntriesOf(read.leads, questions.projects, Date.now())
  return { ...line, needsYou: hostAskCountOf(entries, hostNeedsYouOf(questions.projects)) }
}

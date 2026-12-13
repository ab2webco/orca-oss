import type { TuiAgent as UpstreamTuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent'
import type { TuiAgent } from '../../../../../../shared/tui-agent'

const upstreamListByOurs = new WeakMap<readonly TuiAgent[], UpstreamTuiAgent[]>()

function isUpstreamTuiAgent(agent: TuiAgent): agent is UpstreamTuiAgent {
  return agent !== 'claude-zai'
}

/** A host's detected agents as upstream's copied inventory reads them: our own agents (claude-zai)
 *  have no entry in upstream's catalog, so they are left out. The same array when there are none,
 *  and one stable copy per list otherwise, so store selectors keep their identity. */
export function toUpstreamDetectedAgents(agents: TuiAgent[]): UpstreamTuiAgent[]
export function toUpstreamDetectedAgents(agents: TuiAgent[] | null): UpstreamTuiAgent[] | null
export function toUpstreamDetectedAgents(agents: TuiAgent[] | null): UpstreamTuiAgent[] | null {
  if (!agents || agents.every(isUpstreamTuiAgent)) {
    return agents as UpstreamTuiAgent[] | null
  }
  let upstream = upstreamListByOurs.get(agents)
  if (!upstream) {
    upstream = agents.filter(isUpstreamTuiAgent)
    upstreamListByOurs.set(agents, upstream)
  }
  return upstream
}

/** The same, for a detection still in flight. */
export function toUpstreamDetectedAgentsLater(
  agents: Promise<TuiAgent[]>
): Promise<UpstreamTuiAgent[]> {
  return agents.then((list) => toUpstreamDetectedAgents(list))
}

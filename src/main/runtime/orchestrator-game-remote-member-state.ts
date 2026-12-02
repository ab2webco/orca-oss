import { detectAgentStatusFromTitle } from '../../shared/agent-title-status'
import type { RemoteMemberAgent } from '../../shared/orchestrator-game-remote-agent'
import { gameAgentStateOf, type GameAgent } from '../../shared/orchestrator-game-state'
import type {
  RemoteGameMemberShow,
  RemoteGameMemberSource
} from './orchestrator-game-remote-members'

const TITLE_STATES = {
  working: 'working',
  permission: 'waiting',
  idle: 'idle'
} as const

export type RemoteMemberReading = {
  starting: boolean
  gone: boolean
  /** The host's hook reading, kept unless the member is gone. */
  agent: RemoteMemberAgent | null
  state: GameAgent['state']
}

/** What a remote member's row says from its host's answer; `answered` is false when the host was silent. */
export function remoteMemberReadingOf(
  source: Pick<RemoteGameMemberSource, 'starting' | 'finished'>,
  answer: { answered: boolean; show: RemoteGameMemberShow | null }
): RemoteMemberReading {
  const { show } = answer
  // Why: the host shows no terminal until the launch's handshake ends, so a start is not a close (ORCA-1263).
  const closed = answer.answered && (show === null || show.liveness === 'gone')
  const hookState = show?.agent ? gameAgentStateOf(show.agent.state) : null
  // Why: until its start ends the brief may not be in, so a pane with no hook or an idle one is no idle member (ORCA-1535).
  const starting =
    answer.answered &&
    source.starting === true &&
    !source.finished &&
    (closed || hookState === null || hookState === 'idle')
  const gone = closed && !starting
  // Why: the hooks see a member keep working after its dispatch settles (ORCA-837).
  const agent = gone ? null : (show?.agent ?? null)
  const titleState = show?.title ? detectAgentStatusFromTitle(show.title) : null
  const state: GameAgent['state'] = starting
    ? 'working'
    : agent
      ? gameAgentStateOf(agent.state)
      : source.finished
        ? 'done'
        : titleState
          ? TITLE_STATES[titleState]
          : 'idle'
  return { starting, gone, agent, state }
}

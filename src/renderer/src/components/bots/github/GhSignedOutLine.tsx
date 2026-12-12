// ORCA-1718 stand-in: our build reads no bot's GitHub, so gh never reads as signed out on a bot's computer.
import type { BotGitHubView } from '@/lib/bot-github-state'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'

/** The computer gh is signed out on, or null: always null on our build. */
export function useGhSignedOutHost(_hostId: ExecutionHostId, _view: BotGitHubView): string | null {
  return null
}

export function GhSignedOutLine(_props: { host: string }): React.JSX.Element | null {
  return null
}

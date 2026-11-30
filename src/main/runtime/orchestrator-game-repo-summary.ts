import {
  gameRepoSummaryOf,
  type GameRepoRecord,
  type GameRepoSummary
} from '../../shared/orchestrator-game-member-repo-scope'
import { detectGitOwnRemoteKey } from '../repo-git-remote-identity'

export { gameRepoSummaryOf, type GameRepoRecord }

/** A repo in this Orca's store, whose remotes it can read to find a fork's own. */
export const localGameRepoSummaryOf = async (repo: GameRepoRecord): Promise<GameRepoSummary> =>
  repo.gitRemoteIdentity?.remoteName === 'upstream'
    ? {
        ...gameRepoSummaryOf(repo),
        ownRemoteKey: await detectGitOwnRemoteKey(repo.path, repo.connectionId)
      }
    : gameRepoSummaryOf(repo)

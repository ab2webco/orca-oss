import type { HostedReviewInfo } from '../../shared/hosted-review'
import { assertRemoteUrlReadable } from '../git/remote-url-probe'
import { repoHasRemote } from '../git/repo-remote-presence'
import { getForgeProviderForRepository, type ForgeProviderId } from './forge-provider'
import { withHostedReviewBranchCache } from './hosted-review-branch-cache'
import {
  getHostedReviewLocalGitOptions,
  type HostedReviewExecutionOptions
} from './hosted-review-git-options'

function reviewLinkForProvider(
  input: Parameters<typeof getHostedReviewForBranch>[0],
  provider: ForgeProviderId
): { linkedReviewNumber?: number | null; fallbackReviewNumber?: number | null } {
  switch (provider) {
    case 'github':
      return {
        linkedReviewNumber: input.linkedGitHubPR ?? null,
        fallbackReviewNumber: input.linkedGitHubPR == null ? (input.fallbackGitHubPR ?? null) : null
      }
    case 'gitlab':
      return { linkedReviewNumber: input.linkedGitLabMR ?? null }
    case 'bitbucket':
      return { linkedReviewNumber: input.linkedBitbucketPR ?? null }
    case 'azure-devops':
      return { linkedReviewNumber: input.linkedAzureDevOpsPR ?? null }
    case 'gitea':
      return { linkedReviewNumber: input.linkedGiteaPR ?? null }
  }
}

export async function getHostedReviewForBranch(
  input: {
    repoPath: string
    connectionId?: string | null
    branch: string
    linkedGitHubPR?: number | null
    fallbackGitHubPR?: number | null
    linkedGitLabMR?: number | null
    linkedBitbucketPR?: number | null
    linkedAzureDevOpsPR?: number | null
    linkedGiteaPR?: number | null
    currentHeadOid?: string | null
    /**
     * Set by surfaces that only ever render the selected worktree, which is the
     * one branch cheap enough to re-check per minute (#11532).
     */
    active?: boolean
    /** Told when the answer is a cached one, served because the lookup failed or backs off. */
    onStaleAnswer?: () => void
  } & HostedReviewExecutionOptions
): Promise<HostedReviewInfo | null> {
  const branchName = input.branch.replace(/^refs\/heads\//, '')
  // Why: detached HEAD cannot use branch lookup, but provider-specific exact
  // ids can still resolve the review without probing an empty branch name.
  if (
    !branchName &&
    input.linkedGitHubPR == null &&
    input.fallbackGitHubPR == null &&
    input.linkedGitLabMR == null &&
    input.linkedBitbucketPR == null &&
    input.linkedAzureDevOpsPR == null &&
    input.linkedGiteaPR == null
  ) {
    return null
  }

  const headOid = input.currentHeadOid?.trim() || null
  // Why (#11532): every client polls this one entry point, and they share the
  // host's per-user API quota, so the cache has to sit above the provider call.
  return withHostedReviewBranchCache(
    { ...input, branch: branchName },
    {
      headOid,
      ...(input.active === true ? { active: true } : {}),
      ...(input.onStaleAnswer ? { onStaleAnswer: input.onStaleAnswer } : {})
    },
    async () => {
      const remoteContext = {
        repoPath: input.repoPath,
        connectionId: input.connectionId,
        ...getHostedReviewLocalGitOptions(input)
      }
      // Why: with no remote no provider can match; skip probing all five of them on every pass (ORCA-1801).
      if ((await repoHasRemote(remoteContext)) === false) {
        return null
      }
      const provider = await getForgeProviderForRepository({
        repoPath: input.repoPath,
        connectionId: input.connectionId,
        ...(input.localGitExecOptions ? { localGitExecOptions: input.localGitExecOptions } : {})
      })
      if (!provider) {
        // Why: forge detection swallows probe failures, so a remote read that
        // was killed on its deadline (or lost its relay) would otherwise be
        // cached as a definitive "no review" for the whole no-review interval.
        // Throwing keeps it on the cache's failure path instead (P1-D).
        await assertRemoteUrlReadable(remoteContext)
        return null
      }
      return provider.getReviewForBranch({
        repoPath: input.repoPath,
        connectionId: input.connectionId,
        branch: branchName,
        ...(input.localGitExecOptions ? { localGitExecOptions: input.localGitExecOptions } : {}),
        githubCurrentHeadOid: headOid,
        ...reviewLinkForProvider(input, provider.id)
      })
    }
  )
}

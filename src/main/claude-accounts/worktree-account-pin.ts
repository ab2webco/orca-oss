import type { ClaudeManagedAccount, GlobalSettings } from '../../shared/types'
import { parseWslUncPath } from '../../shared/wsl-paths'
import type { ProjectExecutionRuntimeResolution } from '../../shared/project-execution-runtime'
import { getRepoIdFromWorktreeId } from '../../shared/worktree/id'
import type { Store } from '../persistence'
import { resolveLocalProjectRuntimeForRepo } from '../local-project-runtime-resolution'
import { startSpan } from '../observability/tracer'

type ClaudeAccountPinStore = {
  getSettings(): Pick<GlobalSettings, 'claudeManagedAccounts'>
}

type PinnedClaudeAccount = Pick<
  ClaudeManagedAccount,
  'id' | 'email' | 'managedAuthRuntime' | 'wslDistro'
> & { managedAuthPath?: string }

/** Where a launch runs: the host, or a WSL distro (null = the default distro). */
export type ClaudeLaunchRuntime = { runtime: 'host' } | { runtime: 'wsl'; wslDistro: string | null }

export function isManagedClaudeAccountId(store: ClaudeAccountPinStore, accountId: string): boolean {
  return store.getSettings().claudeManagedAccounts.some((account) => account.id === accountId)
}

export function normalizeClaudeAccountPinForCreate(
  store: ClaudeAccountPinStore,
  accountId: string | null | undefined
): string | null | undefined {
  if (typeof accountId !== 'string' || isManagedClaudeAccountId(store, accountId)) {
    return accountId
  }
  // Why: a slow worktree create may finish after its selected account was
  // removed; inherit global auth instead of durably resurrecting a dead pin.
  return null
}

export function assertValidClaudeAccountPin(
  store: ClaudeAccountPinStore,
  accountId: string | null | undefined
): void {
  if (typeof accountId === 'string' && !isManagedClaudeAccountId(store, accountId)) {
    throw new Error('That Claude account no longer exists.')
  }
}

export function claudeAccountLaunchRuntimeOf(account: PinnedClaudeAccount): ClaudeLaunchRuntime {
  if (account.managedAuthRuntime !== 'wsl') {
    return { runtime: 'host' }
  }
  // Legacy default-WSL records may omit wslDistro while their UNC path names it.
  const distro = account.wslDistro?.trim() || parseWslUncPath(account.managedAuthPath ?? '')?.distro
  return { runtime: 'wsl', wslDistro: distro || null }
}

export function claudeLaunchRuntimeLabel(target: ClaudeLaunchRuntime): string {
  if (target.runtime === 'host') {
    return 'the host'
  }
  return target.wslDistro ? `WSL ${target.wslDistro}` : 'the default WSL distro'
}

/** Null skips the check: SSH runs on its own host, and an unresolved project runtime is decided at launch. */
export function claudeLaunchRuntimeOfRepo(
  repo: { path: string; connectionId?: string | null },
  projectRuntime?: ProjectExecutionRuntimeResolution
): ClaudeLaunchRuntime | null {
  if (repo.connectionId) {
    return null
  }
  const wsl = parseWslUncPath(repo.path)
  if (wsl) {
    return { runtime: 'wsl', wslDistro: wsl.distro }
  }
  // Why: a drive-letter repo in a WSL project launches Claude in that distro (pty.ts).
  if (projectRuntime?.status !== 'resolved') {
    return null
  }
  return projectRuntime.runtime.kind === 'wsl'
    ? { runtime: 'wsl', wslDistro: projectRuntime.runtime.distro }
    : { runtime: 'host' }
}

/** The refusal text when a pinned account cannot run where the launch runs, else null. */
export function claudeAccountRuntimeMismatchOf(
  account: PinnedClaudeAccount,
  target: ClaudeLaunchRuntime
): string | null {
  const own = claudeAccountLaunchRuntimeOf(account)
  // Why a default-distro side passes: which distro is the default is only known at
  // launch, where prepareForClaudeLaunch resolves it and still refuses a mismatch.
  const matches =
    own.runtime === target.runtime &&
    (own.runtime === 'host' ||
      own.wslDistro === null ||
      (target.runtime === 'wsl' &&
        (target.wslDistro === null ||
          own.wslDistro.toLowerCase() === target.wslDistro.toLowerCase())))
  if (matches) {
    return null
  }
  const where = claudeLaunchRuntimeLabel(target)
  const location = target.runtime === 'wsl' ? 'WSL' : 'Host'
  const launchesIn = target.runtime === 'wsl' ? `in ${where}` : `on ${where}`
  return `The Claude account ${account.email} lives on ${claudeLaunchRuntimeLabel(own)}, so it cannot launch Claude ${launchesIn}. Pick an account added for ${where}, or add one in Settings → Accounts with Account location set to ${location}.`
}

/** Where a runtime-mismatched pin was refused. */
export type ClaudeAccountRuntimeMismatchStage = 'worktree-create' | 'assign-account' | 'launch'

function claudeLaunchRuntimeKey(target: ClaudeLaunchRuntime): string {
  return target.runtime === 'host' ? 'host' : `wsl:${target.wslDistro ?? 'default'}`
}

/** Writes the refusal to main.trace.ndjson, which a console.warn never reached. */
export function traceClaudeAccountRuntimeMismatch(
  stage: ClaudeAccountRuntimeMismatchStage,
  account: PinnedClaudeAccount,
  target: ClaudeLaunchRuntime
): void {
  startSpan('claude.account.runtime_mismatch', {
    attributes: {
      stage,
      account_id: account.id,
      account_runtime: claudeLaunchRuntimeKey(claudeAccountLaunchRuntimeOf(account)),
      target_runtime: claudeLaunchRuntimeKey(target)
    }
  }).fail('The pinned Claude account cannot launch in the target runtime')
}

/** Refuses, before a worktree exists, a pin whose account cannot launch in the repo's runtime. */
export function assertClaudeAccountPinMatchesRepoRuntime(
  accounts: readonly PinnedClaudeAccount[],
  accountId: string | null | undefined,
  repo: { path: string; connectionId?: string | null },
  projectRuntime?: ProjectExecutionRuntimeResolution,
  stage: ClaudeAccountRuntimeMismatchStage = 'worktree-create'
): void {
  if (typeof accountId !== 'string') {
    return
  }
  const target = claudeLaunchRuntimeOfRepo(repo, projectRuntime)
  const account = accounts.find((candidate) => candidate.id === accountId)
  if (!target || !account) {
    return
  }
  const mismatch = claudeAccountRuntimeMismatchOf(account, target)
  if (mismatch) {
    traceClaudeAccountRuntimeMismatch(stage, account, target)
    throw new Error(mismatch)
  }
}

/** Refuses Assign Account on an existing worktree whose repo runs where the account cannot. */
export function assertClaudeAccountPinMatchesWorktreeRuntime(
  store: Store,
  worktreeId: string,
  accountId: string | null | undefined
): void {
  if (typeof accountId !== 'string') {
    return
  }
  const repo = store.getRepo(getRepoIdFromWorktreeId(worktreeId))
  if (!repo) {
    return
  }
  assertClaudeAccountPinMatchesRepoRuntime(
    store.getSettings().claudeManagedAccounts,
    accountId,
    repo,
    resolveLocalProjectRuntimeForRepo(store, repo),
    'assign-account'
  )
}

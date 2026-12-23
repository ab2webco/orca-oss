import { copyFileSync, existsSync } from 'node:fs'
import type { Repo } from '../../../shared/types'
import type { CheckoutProbe } from '../../repo-checkout-probe'
import type { StoreOwnedPersistedState } from '../loading-store/store-owned-state'
import {
  applyPairedHostRepoRepair,
  findLocalCheckoutCandidates,
  planPairedHostRepoRepair,
  type PairedHostRepoRepair,
  type SavedRuntimeEnvironment
} from './paired-host-repo-repair'

export type PairedHostRepairRunOptions = {
  dataFile: string
  /** Reads the saved environments; it may throw when their file is unreadable. */
  listEnvironments: () => readonly SavedRuntimeEnvironment[]
  /** What sits at `path` on this disk; null when it cannot tell. */
  probeCheckout: (path: string, kind: 'git' | 'folder') => Promise<CheckoutProbe | null>
  log?: (message: string) => void
  warn?: (message: string) => void
}

export function pairedHostRepairBackupPath(dataFile: string): string {
  return `${dataFile}.before-paired-host-repair`
}

/** A remote on one side only is not the same checkout; an identity never probed (undefined) says nothing. */
function checkoutMatches(repo: Repo, found: CheckoutProbe | null): boolean {
  if (repo.kind === 'folder') {
    return found?.kind === 'folder'
  }
  if (found?.kind !== 'git') {
    return false
  }
  const recorded = repo.gitRemoteIdentity
  if (recorded === undefined) {
    return true
  }
  return found.remoteKey === (recorded?.canonicalKey ?? null)
}

async function confirmLocalCheckouts(
  state: StoreOwnedPersistedState,
  environments: readonly SavedRuntimeEnvironment[],
  probe: PairedHostRepairRunOptions['probeCheckout']
): Promise<Set<string>> {
  const candidates = findLocalCheckoutCandidates(state, environments).filter((repo) =>
    existsSync(repo.path)
  )
  const found = await Promise.all(
    candidates.map(async (repo) => {
      try {
        return await probe(repo.path, repo.kind === 'folder' ? 'folder' : 'git')
      } catch {
        return null
      }
    })
  )
  return new Set(
    candidates.filter((repo, index) => checkoutMatches(repo, found[index])).map((repo) => repo.id)
  )
}

function describe(step: PairedHostRepoRepair): string {
  switch (step.kind) {
    case 'restore-local':
      return `repo ${step.repoId} ${step.from} -> local${step.absorbedRepoId ? ` (absorbed ${step.absorbedRepoId})` : ''}`
    case 'host-name-to-id':
      return `repo ${step.repoId} ${step.from} -> ${step.to}`
    case 'session-name-to-id':
      return `sessions ${step.from} -> ${step.to}`
    case 'worktree-host':
      return `worktrees of repo ${step.repoId} ${step.from} -> ${step.to}`
  }
}

/**
 * Repairs records a paired host's setup stamped onto this computer's own project (ORCA-1808). Before
 * the first change it keeps one copy of the data file, which later runs never overwrite.
 */
export async function runPairedHostRepoRepair(
  state: StoreOwnedPersistedState,
  options: PairedHostRepairRunOptions
): Promise<PairedHostRepoRepair[]> {
  let environments: readonly SavedRuntimeEnvironment[]
  try {
    environments = options.listEnvironments()
  } catch (error) {
    // Why: the error message can carry the user's data path; the log names ids only.
    const name = error instanceof Error ? error.name : typeof error
    ;(options.warn ?? console.warn)(
      `[repos] paired-host repair skipped: saved environments unreadable (${name})`
    )
    return []
  }
  const confirmed = await confirmLocalCheckouts(state, environments, options.probeCheckout)
  const plan = planPairedHostRepoRepair(state, environments, confirmed)
  if (plan.length === 0) {
    return plan
  }
  const backup = pairedHostRepairBackupPath(options.dataFile)
  if (existsSync(options.dataFile) && !existsSync(backup)) {
    copyFileSync(options.dataFile, backup)
  }
  applyPairedHostRepoRepair(state, plan)
  const log = options.log ?? ((message: string) => console.info(message))
  log(`[repos] paired-host repair: ${plan.map(describe).join('; ')}`)
  return plan
}

import { copyFileSync, existsSync } from 'node:fs'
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
  /** The git remote key of the checkout at `path` on this disk; null when it cannot tell. */
  probeCheckoutRemoteKey: (path: string) => Promise<string | null>
  log?: (message: string) => void
  warn?: (message: string) => void
}

export function pairedHostRepairBackupPath(dataFile: string): string {
  return `${dataFile}.before-paired-host-repair`
}

async function confirmLocalCheckouts(
  state: StoreOwnedPersistedState,
  probe: PairedHostRepairRunOptions['probeCheckoutRemoteKey']
): Promise<Set<string>> {
  const candidates = findLocalCheckoutCandidates(state).filter((repo) => existsSync(repo.path))
  const keys = await Promise.all(candidates.map((repo) => probe(repo.path).catch(() => null)))
  const confirmed = new Set<string>()
  candidates.forEach((repo, index) => {
    const key = keys[index]
    const recorded = repo.gitRemoteIdentity?.canonicalKey
    if (key && (!recorded || recorded === key)) {
      confirmed.add(repo.id)
    }
  })
  return confirmed
}

function describe(step: PairedHostRepoRepair): string {
  switch (step.kind) {
    case 'restore-local':
      return `repo ${step.repoId} ${step.from} -> local${step.absorbedRepoId ? ` (absorbed ${step.absorbedRepoId})` : ''}`
    case 'host-name-to-id':
      return `repo ${step.repoId} ${step.from} -> ${step.to}`
    case 'session-name-to-id':
      return `sessions ${step.from} -> ${step.to}`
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
  const confirmed = await confirmLocalCheckouts(state, options.probeCheckoutRemoteKey)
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

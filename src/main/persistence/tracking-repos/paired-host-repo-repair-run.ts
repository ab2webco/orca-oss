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
  environments: readonly SavedRuntimeEnvironment[]
  /** The git remote key of the checkout at `path` on this disk; null when it cannot tell. */
  probeCheckoutRemoteKey: (path: string) => Promise<string | null>
  log?: (message: string) => void
}

export function pairedHostRepairBackupPath(dataFile: string): string {
  return `${dataFile}.before-paired-host-repair`
}

async function confirmLocalCheckouts(
  state: StoreOwnedPersistedState,
  probe: PairedHostRepairRunOptions['probeCheckoutRemoteKey']
): Promise<Set<string>> {
  const confirmed = new Set<string>()
  for (const repo of findLocalCheckoutCandidates(state)) {
    if (!existsSync(repo.path)) {
      continue
    }
    const key = await probe(repo.path).catch(() => null)
    const recorded = repo.gitRemoteIdentity?.canonicalKey
    if (key && (!recorded || recorded === key)) {
      confirmed.add(repo.id)
    }
  }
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
  const confirmed = await confirmLocalCheckouts(state, options.probeCheckoutRemoteKey)
  const plan = planPairedHostRepoRepair(state, options.environments, confirmed)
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

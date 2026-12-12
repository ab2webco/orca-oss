import type { SkillDiscoveryResult, SkillDiscoveryTarget } from '../../shared/skills'
import type {
  SkillFreshnessInventory,
  SkillRepairPreview,
  SkillRepairResult,
  SkillUpdateRun,
  SkillUpdateStartResult
} from '../../shared/skill-freshness'
import type {
  SkillDeletePlan,
  SkillDeleteRequest,
  SkillDeleteResult
} from '../../shared/skills/deletion/skill-delete-contract'

export type SkillsApi = {
  previewRepair: (placementId: string) => Promise<SkillRepairPreview>
  repairUnrecognized: (request: {
    placementId: string
    expectedObservedPackageDigest: string
  }) => Promise<SkillRepairResult>
  discover: (target?: SkillDiscoveryTarget) => Promise<SkillDiscoveryResult>
  freshnessInventory: () => Promise<SkillFreshnessInventory>
  startUpdateRun: (names: string[]) => Promise<SkillUpdateStartResult>
  cancelUpdateRun: () => Promise<void>
  acknowledgeUpdateRun: () => Promise<void>
  getUpdateRun: () => Promise<SkillUpdateRun>
  onUpdateRun: (callback: (run: SkillUpdateRun) => void) => () => void
  /** False here: skill deletion is not in this build, so the copied UI hides it. */
  deleteSupported: () => Promise<boolean>
  previewDelete: (request: SkillDeleteRequest) => Promise<SkillDeletePlan>
  delete: (request: SkillDeleteRequest) => Promise<SkillDeleteResult>
}

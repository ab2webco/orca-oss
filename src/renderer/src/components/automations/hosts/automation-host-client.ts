// ORCA-1718 stand-in: our build's chat lists no runtime automations, so every chat card reads its automation as gone.
import type {
  Automation,
  AutomationUpdateInput
} from '../../../../../shared/automations/automation-definition'
import type { AutomationRun } from '../../../../../shared/automations/history/automation-run'

export type AutomationHostTarget =
  | { kind: 'local' }
  | { kind: 'environment'; environmentId: string }

function notFound(automationId: string): Error {
  return new Error(`Automation not found: ${automationId}`)
}

/** Rejects as not found, so a chat's automation card shows "deleted" and none of its controls. */
export async function showAutomationForTarget(
  _target: AutomationHostTarget,
  automationId: string
): Promise<Automation> {
  throw notFound(automationId)
}

/** Its host's message for an id it does not have. */
export function isAutomationNotFoundError(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith('Automation not found')
}

export async function listRecentAutomationRunsForTarget(
  _target: AutomationHostTarget,
  _automationId: string,
  _limit: number
): Promise<AutomationRun[]> {
  return []
}

// Unreachable: Run now and the pause switch show only for an automation a host returned.
export async function updateAutomationForTarget(
  automation: Pick<Automation, 'id' | 'runContext'>,
  _updates: AutomationUpdateInput,
  _sourceTarget?: AutomationHostTarget | null
): Promise<Automation> {
  throw notFound(automation.id)
}

// Unreachable: a wait's Cancel shows only for a listed bot's wait.
export async function deleteAutomationForTarget(
  automation: Pick<Automation, 'id' | 'runContext'>,
  _sourceTarget?: AutomationHostTarget | null
): Promise<void> {
  throw notFound(automation.id)
}

export async function runAutomationNowForTarget(
  automation: Pick<Automation, 'id' | 'runContext'>,
  _sourceTarget?: AutomationHostTarget | null
): Promise<AutomationRun> {
  throw notFound(automation.id)
}

import { useMemo } from 'react'
import { useAppStore } from '@/store'
import { parseExecutionHostId, type ExecutionHostId } from '../../../../shared/execution-host'
import type { TeamMachine } from '../../../../shared/team-panel-model-types'
import { useSidebarTeamRosterStore } from './sidebar-team-roster'

/** A paired host's member slots as the lead's game state publishes them (V30's `m1 · 2 de 5`). */
export type HostHeaderSlots = { running: number; cap: number }

/**
 * The slots of the runtime host `environmentId`, or null when the lead publishes no cap for it.
 * Why the name too: game state names a host by its saved environment, and knows its id only from a member on it.
 */
export function hostHeaderSlotsOf(
  machines: readonly TeamMachine[] | null,
  environmentId: string,
  environmentName: string | null
): HostHeaderSlots | null {
  const machine = machines?.find(
    ({ host }) =>
      host.kind === 'remote' &&
      (host.environmentId === environmentId ||
        (host.environmentId === null && environmentName !== null && host.name === environmentName))
  )
  return machine && machine.cap !== null ? { running: machine.running, cap: machine.cap } : null
}

export function useHostHeaderSlots(hostId: ExecutionHostId): HostHeaderSlots | null {
  const parsed = parseExecutionHostId(hostId)
  const environmentId = parsed?.kind === 'runtime' ? parsed.environmentId : null
  const environmentName = useAppStore((s) =>
    environmentId === null
      ? null
      : (s.runtimeEnvironments.find((one) => one.id === environmentId)?.name ?? null)
  )
  const machines = useSidebarTeamRosterStore((s) => s.machines)
  return useMemo(
    () =>
      environmentId === null ? null : hostHeaderSlotsOf(machines, environmentId, environmentName),
    [machines, environmentId, environmentName]
  )
}

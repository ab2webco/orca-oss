import { useAppStore } from '@/store'
import type { RuntimeClientTarget } from '@/runtime/runtime-rpc-client'
import { useTeamLocalHostName } from '@/lib/team-local-host-label'
import { teamReadHostName } from '@/lib/paired-host-name'
import { useTeamReadTarget } from './use-team-panel-model'

/** What a `local` host read from `target` reads as: this machine's name, or that paired host's. */
export function useReadHostName(target: RuntimeClientTarget | null): string {
  const localName = useTeamLocalHostName()
  return useAppStore((s) => teamReadHostName(s, target, localName))
}

/** What a shown team's `local` host reads as: this machine's name, or the paired host's it came from. */
export function useTeamReadHostName(): string {
  return useReadHostName(useTeamReadTarget())
}

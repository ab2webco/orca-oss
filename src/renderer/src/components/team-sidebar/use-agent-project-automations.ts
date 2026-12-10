import { useEffect, useState } from 'react'
import { useAppStore } from '@/store'
import {
  getAutomationTargetFromHostId,
  listAutomationsForTarget
} from '@/components/automations/automation-host-client'
import { getRepoExecutionHostId } from '../../../../shared/execution-host'
import { getAutomationRunRepoId } from '../../../../shared/automation-run-identity'
import type { Automation } from '../../../../shared/automations-types'

export type AgentProjectAutomations =
  | { kind: 'loading' }
  | { kind: 'ready'; automations: Automation[] }
  | { kind: 'unavailable' }

/** The project's automations, read from the host the project runs on; agents have none of their own yet. */
export function useAgentProjectAutomations(repoId: string | null): AgentProjectAutomations {
  const hostId = useAppStore((s) => {
    const repo = repoId ? s.repos.find((one) => one.id === repoId) : null
    return repo ? getRepoExecutionHostId(repo) : null
  })
  const [read, setRead] = useState<{ key: string; value: AgentProjectAutomations } | null>(null)
  const key = `${repoId ?? ''}|${hostId ?? ''}`
  useEffect(() => {
    if (!repoId || !hostId) {
      return
    }
    let cancelled = false
    listAutomationsForTarget(getAutomationTargetFromHostId(hostId)).then(
      (all) => {
        if (!cancelled) {
          const automations = all.filter((one) => getAutomationRunRepoId(one) === repoId)
          setRead({ key, value: { kind: 'ready', automations } })
        }
      },
      () => {
        if (!cancelled) {
          setRead({ key, value: { kind: 'unavailable' } })
        }
      }
    )
    return () => {
      cancelled = true
    }
  }, [hostId, key, repoId])
  if (!repoId || !hostId) {
    return { kind: 'unavailable' }
  }
  return read?.key === key ? read.value : { kind: 'loading' }
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import type { GameOwnerQuestionProject } from '../../../src/shared/orchestrator-game-owner-questions'
import type { RpcClient } from '../transport/rpc-client'
import { sendSingleFlightRequest } from '../transport/request-single-flight'
import { hostCapabilitiesOf } from '../hosts/home-host-team-fetch'
import { readHostLeads, type HostLeadState } from '../hosts/host-team-read'
import { hostLeadEntriesOf, type HostLeadEntry } from './host-team-model'

// Why 20 s: the same pace as the lead's Team sheet, which reads the same game.state cache.
const HOST_LEADS_REFRESH_MS = 20_000

export type HostLeadsState =
  | { kind: 'loading' }
  | { kind: 'unsupported' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; leads: HostLeadState[] }

export type HostLeads = {
  state: HostLeadsState
  entries: HostLeadEntry[]
  refresh: () => void
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** The host's live leads, read while its Team view shows; a failed refresh keeps the leads shown. */
export function useHostLeads(args: {
  client: RpcClient | null
  hostId: string | undefined
  active: boolean
  projects: readonly GameOwnerQuestionProject[]
}): HostLeads {
  const { client, hostId, active, projects } = args
  // Why keyed by host: another host's leads must never show under this one's name.
  const [read, setRead] = useState<{ hostId: string; state: HostLeadsState } | null>(null)
  const state: HostLeadsState = read && read.hostId === hostId ? read.state : { kind: 'loading' }
  const [now, setNow] = useState(() => Date.now())
  const generationRef = useRef(0)
  const refreshRef = useRef<() => void>(() => {})

  useEffect(() => {
    if (!active || !client || !hostId) {
      return
    }
    const generation = ++generationRef.current
    const update = (next: (current: HostLeadsState) => HostLeadsState): void =>
      setRead((current) => ({
        hostId,
        state: next(current?.hostId === hostId ? current.state : { kind: 'loading' })
      }))
    const readLeads = async (): Promise<void> => {
      if (AppState.currentState !== 'active') {
        return
      }
      // Why: a Retry under an error must show that it is reading again.
      update((current) => (current.kind === 'error' ? { kind: 'loading' } : current))
      try {
        const status = await sendSingleFlightRequest(client, hostId, 'status.get')
        const leads = await readHostLeads(
          client,
          status.ok ? hostCapabilitiesOf(status.result) : []
        )
        if (generationRef.current === generation) {
          setNow(Date.now())
          update(() =>
            leads.status === 'ok' ? { kind: 'ready', leads: leads.leads } : { kind: 'unsupported' }
          )
        }
      } catch (error) {
        if (generationRef.current === generation) {
          const message = messageOf(error)
          update((current) => (current.kind === 'ready' ? current : { kind: 'error', message }))
        }
      }
    }
    refreshRef.current = () => void readLeads()
    void readLeads()
    const interval = setInterval(() => void readLeads(), HOST_LEADS_REFRESH_MS)
    return () => {
      generationRef.current++
      clearInterval(interval)
      refreshRef.current = () => {}
    }
  }, [active, client, hostId])

  const entries = useMemo(
    () => (state.kind === 'ready' ? hostLeadEntriesOf(state.leads, projects, now) : []),
    [state, projects, now]
  )
  const refresh = useCallback(() => refreshRef.current(), [])
  return { state, entries, refresh }
}

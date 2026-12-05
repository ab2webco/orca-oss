import { useEffect, useState } from 'react'
import { useAppStore } from '@/store'
import {
  resolveMobilePairingConnectionMode,
  type MobilePairingConnectionMode
} from '../../../../shared/mobile-pairing-connection-mode'
import type { OrcaProfileAuthStatus } from '../../../../shared/orca-profiles'

/** A build with no Relay endpoint (and no session) can only pair over LAN. */
export function isMobileRelayUnavailableInBuild(
  authStatus: OrcaProfileAuthStatus | null | undefined
): boolean {
  return authStatus?.configured === false && authStatus.state !== 'connected'
}

/**
 * Selected pairing path, seeded from the persisted preference and re-synced
 * when it changes. Anywhere is the default; an explicit saved `local-only`
 * means the user already chose same-network only. A build with no Relay reads
 * as LAN without persisting it, so the saved choice returns with Relay. Shared
 * by MobilePage and MobilePane so the two surfaces cannot resolve it differently.
 */
export function useMobilePairingConnectionMode(): [
  MobilePairingConnectionMode,
  React.Dispatch<React.SetStateAction<MobilePairingConnectionMode>>
] {
  const savedConnectionMode = useAppStore((s) => s.settings?.mobilePairingConnectionMode)
  const relayUnavailable = useAppStore((s) =>
    isMobileRelayUnavailableInBuild(s.orcaProfileAuthStatus)
  )
  const [connectionMode, setConnectionMode] = useState<MobilePairingConnectionMode>(() =>
    resolveMobilePairingConnectionMode(savedConnectionMode)
  )
  useEffect(() => {
    setConnectionMode(resolveMobilePairingConnectionMode(savedConnectionMode))
  }, [savedConnectionMode])
  return [relayUnavailable ? 'local-only' : connectionMode, setConnectionMode]
}

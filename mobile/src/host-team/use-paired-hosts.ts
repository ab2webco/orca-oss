import { useCallback, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { loadHosts } from '../transport/host-store'
import { pairedHostsByFingerprint, type PairedHost } from './host-peer-fingerprint'

/** The phone's paired hosts by fingerprint, read each time the screen gains focus. */
export function usePairedHostsByFingerprint(): Map<string, PairedHost> {
  const [hosts, setHosts] = useState<Map<string, PairedHost>>(new Map())
  // Why on focus: a member card's Pair leaves this screen and comes back to it paired.
  useFocusEffect(
    useCallback(() => {
      let stale = false
      void loadHosts()
        .then((profiles) => {
          if (!stale) {
            setHosts(pairedHostsByFingerprint(profiles))
          }
        })
        // Why ignore: without the list every paired-host member shows the pair hint, which is safe.
        .catch(() => {})
      return () => {
        stale = true
      }
    }, [])
  )
  return hosts
}

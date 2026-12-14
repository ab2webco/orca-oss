import { useEffect, useState } from 'react'
import { loadHosts } from '../transport/host-store'
import { pairedHostsByFingerprint, type PairedHost } from './host-peer-fingerprint'

/** The phone's paired hosts by fingerprint, read once per screen. */
export function usePairedHostsByFingerprint(): Map<string, PairedHost> {
  const [hosts, setHosts] = useState<Map<string, PairedHost>>(new Map())
  useEffect(() => {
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
  return hosts
}

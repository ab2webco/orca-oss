// ORCA-1718 stand-in: our build reads no host's paired-server pairings, so none is known.
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { PairedServerHostRead } from './paired-server-host-match'

const NO_READS: ReadonlyMap<ExecutionHostId, PairedServerHostRead> = new Map()

/** Each connected agent host's pairings, read when `wanted`: none on our build. */
export function usePairedServerHosts(
  _wanted: boolean
): ReadonlyMap<ExecutionHostId, PairedServerHostRead> {
  return NO_READS
}

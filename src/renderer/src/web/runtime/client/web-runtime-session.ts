// ORCA-1718 stand-in: the paired environment is read from our web client's stored pairing (src/renderer/src/web).
import {
  readStoredWebRuntimeEnvironment,
  type StoredWebRuntimeEnvironment
} from '../../web-runtime-environment'

// Why only this: upstream's client, credential and status owners live in our older web client modules.
export function requireActiveEnvironment(): StoredWebRuntimeEnvironment {
  const environment = readStoredWebRuntimeEnvironment()
  if (!environment) {
    throw new Error('Pair this web client with an Orca server first.')
  }
  return environment
}

// ORCA-1718 stand-in: our build has no Google apps to set up, so there is no update notice either.
import type React from 'react'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { useGoogleSignIn } from './use-google-sign-in'

export function useGoogleNewApp(
  _target: RuntimeClientTarget,
  _signIn: Pick<ReturnType<typeof useGoogleSignIn>, 'cancel'>,
  start: () => void
): { newApp: () => void; updateNotice: React.ReactNode } {
  // Unreachable: New app shows only on a listed bot's Google card; `start` says why it fails.
  return { newApp: start, updateNotice: null }
}

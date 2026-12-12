// ORCA-1718 stand-in: our build starts no Google sign-ins, so none waits on Google's page.
import type { GoogleSignInState } from './use-google-sign-in'

export function GoogleSignInWaiting(_props: {
  state: Extract<GoogleSignInState, { kind: 'waiting' }>
  onCancel: () => void
  onNewApp?: () => void
  personal?: boolean
}): React.JSX.Element | null {
  return null
}

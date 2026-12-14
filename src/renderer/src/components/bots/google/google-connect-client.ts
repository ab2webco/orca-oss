// ORCA-1718 stand-in: our build's hosts have no Google, so every host reads as an Orca without it.
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type {
  GoogleAccountView,
  GoogleSignInAsk,
  GoogleSignInPrompt,
  GoogleStatusView
} from '../../../../../shared/google/google-connect-types'

export type GoogleHostView =
  | { status: 'loading' }
  /** A host on an Orca without Google. */
  | { status: 'update-server' }
  | { status: 'failed'; error: string }
  | { status: 'ready'; google: GoogleStatusView }

const NO_GOOGLE: GoogleHostView = { status: 'update-server' }

export async function refreshGoogle(
  _target: RuntimeClientTarget,
  _options: { check?: boolean } = {}
): Promise<GoogleHostView> {
  return NO_GOOGLE
}

export function useGoogleHost(_target: RuntimeClientTarget, _shown = true): GoogleHostView {
  return NO_GOOGLE
}

/** Where the person finishes Google's page: a browser that returns to the host, or a pasted address. */
export type GoogleSignInWay = 'browser' | 'paste'

// Unreachable: Connect Google shows only on a listed bot's card, which our build never has.
export async function connectGoogle(
  _target: RuntimeClientTarget,
  _request: GoogleSignInAsk,
  _onPrompt: (prompt: GoogleSignInPrompt, way: GoogleSignInWay) => void
): Promise<GoogleAccountView> {
  throw new Error('Google sign-in is not available in this build.')
}

/** Stops the sign-in this window runs on its host: there is never one. */
export async function cancelGoogleSignIn(): Promise<void> {}

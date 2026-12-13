// ORCA-1718 stand-in: our build has no bot tools, so a tool has no sign-in face, line or action.
import type { BotRef } from '@/lib/bot-hosts'
import type { BotAgent } from '../../../../shared/bot-types'
import type { BotOwnTool, BotToolProblem } from '../../../../shared/bot-tools'
import type { ConnectorBrowser } from './ConnectorPageBrowserPicker'

export type BotToolSignInFace =
  | 'signed-in'
  | 'needs-sign-in'
  | 'sign-in-again'
  | 'waiting'
  | 'finishing'
  | 'unreachable'
  | 'unsupported'
  | 'update-needed'

export type BotToolSignInAction = {
  face: BotToolSignInFace | null
  /** The status line; null with no face. */
  line: string | null
  /** The button that signs in, when one is due. */
  action: {
    label: string
    run: (destination?: ConnectorBrowser) => void
    busy: boolean
    choices?: readonly ConnectorBrowser[]
  } | null
  /** A sign-in from this window waits on the address its browser lands on, pasted back. */
  pasteBack: boolean
  /** A sign-in from this window is under way. */
  started: boolean
  /** Starts a sign-in whatever the face (a signed-in row's "Sign in again"). */
  signIn: () => void
}

const NO_SIGN_IN: BotToolSignInAction = {
  face: null,
  line: null,
  action: null,
  pasteBack: false,
  started: false,
  // Unreachable: no surface our build has calls it.
  signIn: () => {}
}

export function useBotToolSignInAction(
  _bot: BotRef & { agent?: BotAgent },
  _tool: BotOwnTool,
  _problem: BotToolProblem | undefined
): BotToolSignInAction {
  return NO_SIGN_IN
}

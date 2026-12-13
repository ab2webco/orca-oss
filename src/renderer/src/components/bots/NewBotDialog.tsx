// ORCA-1718 stand-in: our build cannot create bots, so the New bot dialog never opens.
import type * as React from 'react'
import type { Bot } from '../../../../shared/bot-types'
import type { BotAgentSetup } from '../../../../shared/bots/bot-agent-setup'
import type { BotProposal } from '../../../../shared/bots/bot-proposal'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'

/** From a bot's card: the new bot is recorded against it, on whichever computer accepts it. */
export type BotOfferDialogAcceptance = {
  sourceHostId: ExecutionHostId
  explicit: boolean
  busy: boolean
}

export type NewBotDialogProps = {
  open: boolean
  /** Closed with `made` once that bot is created, else dismissed. */
  onOpenChange: (open: boolean, made?: Bot) => void
  onCreated?: (bot: Bot) => void
  initialName?: string
  initialPurpose?: string
  initialSetup?: BotAgentSetup
  initialProjectId?: string
  agentAskedBy?: string
  takingOver?: true
  proposal?: BotProposal
  origin?: string
  returnFocusTo?: React.RefObject<HTMLElement | null>
  onImport?: () => void
  hosts?: readonly ExecutionHostId[]
  offerHostId?: ExecutionHostId
  offerAcceptance?: BotOfferDialogAcceptance
}

export function NewBotDialog(_props: NewBotDialogProps): React.JSX.Element | null {
  return null
}

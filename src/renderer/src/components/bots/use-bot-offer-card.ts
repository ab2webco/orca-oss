// ORCA-1718 stand-in: our build cannot create bots, so a New bot card reads as it was saved and its Create stays blocked.
import type { Bot } from '../../../../shared/bot-types'
import type {
  BotCreateOfferRecord,
  botCreateOfferState
} from '../../../../shared/bots/bot-proposal'
import type { BotOfferDialogAcceptance } from './NewBotDialog'

type OfferState = ReturnType<typeof botCreateOfferState>

const NOTHING_TO_OPEN = (): void => {}

// Unreachable: the card renders only for a listed proposer bot, which our build never has.
export function useBotOfferCard({
  offer,
  proposer,
  legacyState
}: {
  offer: BotCreateOfferRecord
  proposer: Bot
  bots: readonly Bot[]
  legacyState: OfferState
  teammate?: boolean
  editing: boolean
  setEditing: (editing: boolean) => void
  creating: [boolean, (creating: boolean) => void, () => boolean]
}): {
  state: OfferState
  created: Bot | undefined
  hostLabel: string | undefined
  blockedHint: string | null
  canOpen: boolean
  worktrees: BotCreateOfferRecord['proposal']['worktrees']
  agent: BotCreateOfferRecord['proposal']['agent']
  checkHostId: Bot['hostId']
  asked: NonNullable<BotCreateOfferRecord['proposal']['agent']> | null
  edit: () => void
  accept: () => Promise<Bot | null>
  createBlocked: boolean
  checkCreation: (() => void) | null
  openCreated: () => void
  dialog: BotOfferDialogAcceptance | undefined
} {
  return {
    state: legacyState,
    created: undefined,
    hostLabel: undefined,
    blockedHint: null,
    canOpen: false,
    worktrees: offer.proposal.worktrees,
    agent: offer.proposal.agent,
    checkHostId: proposer.hostId,
    asked: null,
    edit: NOTHING_TO_OPEN,
    accept: () => Promise.reject(new Error('Bots are not available in this build.')),
    createBlocked: true,
    checkCreation: null,
    openCreated: NOTHING_TO_OPEN,
    dialog: undefined
  }
}

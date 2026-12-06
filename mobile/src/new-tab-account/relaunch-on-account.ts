import { RotateCcw, UserRound } from 'lucide-react-native'
import type { TuiAgent } from '../../../src/shared/tui-agent'
import type { ActionSheetAction } from '../components/ActionSheetModal'
import type { NewTabAccountChoices } from './new-tab-account-choices'
import { newTabAccountProviderOf } from './new-tab-account-choices'

/** The terminal menu's way out of a pane stuck on an expired login: a fresh agent tab on a managed account, then this tab closes. */
export function relaunchOnAccountActionsOf(args: {
  supported: boolean
  launchAgent: TuiAgent | undefined
  onPress: () => void
}): ActionSheetAction[] {
  if (!args.supported || !newTabAccountProviderOf(args.launchAgent)) {
    return []
  }
  return [
    {
      label: 'Restart on Account…',
      hint: 'New session, then this tab closes',
      icon: RotateCcw,
      closeBeforePress: true,
      onPress: args.onPress
    }
  ]
}

/** One row per account the stuck tab can restart on; empty while the list loads. */
export function relaunchAccountRowsOf(
  choices: NewTabAccountChoices | null,
  onPick: (accountId: string) => void
): ActionSheetAction[] {
  if (!choices) {
    return [
      {
        label: 'Loading Accounts',
        disabled: true,
        loading: true,
        onPress: () => {}
      }
    ]
  }
  if (choices.accounts.length === 0) {
    return [{ label: 'No Account With a Token', disabled: true, onPress: () => {} }]
  }
  return choices.accounts.map((account) => ({
    label: account.id === choices.defaultId ? `${account.label} (default)` : account.label,
    hint: account.usedPercent === null ? undefined : `${account.usedPercent}% of session used`,
    icon: UserRound,
    onPress: () => onPick(account.id)
  }))
}

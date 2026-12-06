import { useCallback, useEffect, useState } from 'react'
import { Check, UserRound } from 'lucide-react-native'
import type { GameAccountProvider } from '../../../src/shared/orchestrator-game-member-agent'
import type { TuiAgent } from '../../../src/shared/tui-agent'
import { decodeAccountsSnapshot, type AccountsSnapshot } from '../components/accounts-snapshot'
import type { ActionSheetAction, ActionSheetSection } from '../components/ActionSheetModal'
import type { RpcClient } from '../transport/rpc-client'
import {
  newTabAccountChoicesOf,
  newTabAccountParamsOf,
  newTabAccountProviderOf,
  type NewTabAccountChoices
} from './new-tab-account-choices'

const PROVIDER_TITLE: Record<GameAccountProvider, string> = {
  claude: 'Claude Account',
  codex: 'Codex Account'
}

const usageHintOf = (usedPercent: number | null): string | undefined =>
  usedPercent === null ? undefined : `${usedPercent}% of session used`

/** The New Tab drawer's account choice (ORCA-1592): read from accounts.list while the drawer is open, on a host that takes the choice. */
export function useNewTabAccount(args: {
  client: RpcClient | null
  supported: boolean
  open: boolean
}) {
  const { client, supported, open } = args
  const [snapshot, setSnapshot] = useState<AccountsSnapshot | null>(null)
  const [chosen, setChosen] = useState<Record<GameAccountProvider, string | null>>({
    claude: null,
    codex: null
  })

  useEffect(() => {
    if (!open || !client || !supported) {
      return
    }
    let stale = false
    void client
      .sendRequest('accounts.list')
      .then((response) => {
        if (!stale && response.ok) {
          setSnapshot(decodeAccountsSnapshot(response.result))
        }
      })
      // Why ignored: with no list the host default still launches on a managed account.
      .catch(() => undefined)
    return () => {
      stale = true
    }
  }, [client, open, supported])

  const choicesOf = useCallback(
    (provider: GameAccountProvider): NewTabAccountChoices | null =>
      supported && snapshot ? newTabAccountChoicesOf(snapshot, provider, Date.now()) : null,
    [snapshot, supported]
  )

  const sectionOf = useCallback(
    (provider: GameAccountProvider): ActionSheetSection | null => {
      const choices = choicesOf(provider)
      if (!choices || choices.accounts.length === 0) {
        return null
      }
      const selected = chosen[provider] ?? choices.defaultId
      return {
        title: PROVIDER_TITLE[provider],
        actions: choices.accounts.map(
          (account): ActionSheetAction => ({
            label: account.id === choices.defaultId ? `${account.label} (default)` : account.label,
            hint: usageHintOf(account.usedPercent),
            icon: account.id === selected ? Check : UserRound,
            skipAutoClose: true,
            onPress: () =>
              setChosen((prev) => ({
                ...prev,
                [provider]: account.id === choices.defaultId ? null : account.id
              }))
          })
        )
      }
    },
    [choicesOf, chosen]
  )

  const paramsFor = useCallback(
    (agent: TuiAgent | undefined) => {
      const provider = newTabAccountProviderOf(agent)
      return supported ? newTabAccountParamsOf(provider, provider ? chosen[provider] : null) : {}
    },
    [chosen, supported]
  )

  return { choicesOf, sectionOf, paramsFor }
}

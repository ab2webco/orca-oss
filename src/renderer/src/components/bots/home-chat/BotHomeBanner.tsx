// ORCA-1718 stand-in: our build has no bot pages, so a chat's header shows no bot pill.
import type { Bot } from '../../../../../shared/bot-types'
import type { BotOnHost } from '@/lib/bot-hosts'

export function BotHomeBanner(_props: {
  bot: Pick<Bot, 'id' | 'name' | 'avatar'> & BotOnHost
  note?: string
  opensPage?: boolean
}): React.JSX.Element | null {
  return null
}

// ORCA-1718 stand-in: upstream's connector list and labels; our build links none of them.
import type { ComponentType } from 'react'
import { Mail, Webhook } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import {
  botDiscordServers,
  botLinearWorkspaces,
  botSlackApps,
  type Bot
} from '../../../../shared/bot-types'
import { DiscordIcon } from '../icons/DiscordIcon'
import { GitHubIcon } from '../icons/GitHubIcon'
import { LinearIcon } from '../icons/LinearIcon'
import { SlackIcon } from '../icons/SlackIcon'

export type BotConnector = {
  id:
    | 'slack'
    | 'discord'
    | 'google'
    | 'linear'
    | 'github'
    | 'webhooks'
    | 'imessage'
    | 'telegram'
    | 'lark'
  label: string
  Icon: ComponentType<{ className?: string }>
  /** False shows the connector as "Coming soon". */
  available: boolean
  /** link: an account the connector list links. chat: set up by asking the bot in its Chat. */
  add: 'link' | 'chat'
}

/** Where people can reach a bot, in the order every connector list shows them. */
export const BOT_CONNECTORS: readonly BotConnector[] = [
  { id: 'slack', label: 'Slack', Icon: SlackIcon, available: true, add: 'link' },
  { id: 'discord', label: 'Discord', Icon: DiscordIcon, available: true, add: 'link' },
  // Our build bundles no Google logo.
  { id: 'google', label: 'Google', Icon: Mail, available: true, add: 'link' },
  { id: 'linear', label: 'Linear', Icon: LinearIcon, available: true, add: 'link' },
  { id: 'github', label: 'GitHub', Icon: GitHubIcon, available: true, add: 'link' },
  {
    id: 'webhooks',
    get label() {
      return translate('bots.webhooks.name', 'Webhooks')
    },
    Icon: Webhook,
    available: true,
    add: 'chat'
  }
]

/** The same test the bot's Connectors settings use, for connectors a bot's own record shows. */
export function connectorAdded(bot: Bot, id: BotConnector['id']): boolean {
  return (
    (id === 'slack' && botSlackApps(bot).length > 0) ||
    (id === 'discord' && botDiscordServers(bot).length > 0) ||
    (id === 'linear' && botLinearWorkspaces(bot).length > 0) ||
    (id === 'github' && bot.github !== null) ||
    (id === 'google' && bot.google === true)
  )
}

/** The action that adds access to a connected account connector, on its chat card and its row. */
export function connectorAddAccessLabel(id: 'slack' | 'linear' | 'github' | 'discord'): string {
  if (id === 'github') {
    return translate('bots.connectors.addGitHubAccess', 'Add repositories or organizations')
  }
  if (id === 'discord') {
    return translate('bots.connectors.addAnotherServer', 'Add another server')
  }
  return translate('bots.connectors.addAnotherWorkspace', 'Add another workspace')
}

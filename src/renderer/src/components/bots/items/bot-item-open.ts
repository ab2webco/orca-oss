// ORCA-1718 stand-in: upstream's item open asks, with its panel choice inlined; our build lists no bots, so none is ever made.
import { useEffect, useSyncExternalStore } from 'react'
import { botRefKey, callBotRpc, type BotRef } from '@/lib/bot-hosts'
import { readBots } from '@/lib/bot-catalog'
import { readHostBots } from '@/lib/bot-catalog-snapshot'
import { readBotGroups } from '@/lib/bot-group-catalog-snapshot'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { useAppStore } from '@/store'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotItem } from '../../../../../shared/bots/bot-items'
import { botOfHomeWorkspace } from '../../../../../shared/bots/bot-homes'
import { findBotByWorkspace } from '../bot-workspace'

type BotItemOpenRequest = { bot: string; uid: string; ownerBotId?: string }

let request: BotItemOpenRequest | null = null
const listeners = new Set<() => void>()

function announce(): void {
  listeners.forEach((listener) => listener())
}

// Our right sidebar has no bot Activity panel to switch to; a mounted bot home takes the ask itself.
export function openBotItem(bot: BotRef, uid: string, ownerBotId?: string): void {
  request = { bot: botRefKey(bot), uid, ownerBotId }
  announce()
}

/** A chat's item chip: the Items panel of the chat's home, a bot's or a group's, opens the item. */
export function openBotItemInHome(uid: string, ownerBotId?: string): void {
  const workspaceId = useAppStore.getState().activeWorktreeId
  const home =
    findBotByWorkspace(readBots(), workspaceId) ?? botOfHomeWorkspace(readBotGroups(), workspaceId)
  if (home) {
    openBotItem(home, uid, ownerBotId)
  }
}

/** How an item link's open ended: `unreachable` when its computer didn't answer, as opposed to
 *  answering that it has no such item; `cancelled` when a newer navigation took over meanwhile. */
export type BotItemNumberOpen = 'opened' | 'missing' | 'unreachable' | 'cancelled'

/** The chat's own home when the item is its bot's or the home is a group's; else the owner's page, opened first. */
function botItemPanel<H extends { id: string }, B extends { id: string }>(
  home: { bot: H; group: boolean },
  ownerId: string,
  hostBots: readonly B[]
): { panel: H | B; opensFirst: B | null } | null {
  if (home.group || home.bot.id === ownerId) {
    return { panel: home.bot, opensFirst: null }
  }
  const owner = hostBots.find((bot) => bot.id === ownerId)
  return owner ? { panel: owner, opensFirst: owner } : null
}

/** An agent's link to its tracked work (`item:<n>`): the item with that number on `home`'s computer. */
export async function openBotItemNumber(
  home: { bot: BotRef; group: boolean },
  number: number,
  openPage: (bot: Bot) => boolean,
  options: { always?: Bot; signal?: AbortSignal } = {}
): Promise<BotItemNumberOpen> {
  const shown = await callBotRpc<{ item: BotItem }>(home.bot, 'bots.items.owner.show', {
    item: String(number),
    newest: true
  }).catch((error: unknown) =>
    error instanceof RuntimeRpcCallError && error.code === 'not_found' ? null : undefined
  )
  if (options.signal?.aborted) {
    return 'cancelled'
  }
  if (shown === undefined) {
    return 'unreachable'
  }
  const target = shown && botItemPanel(home, shown.item.owner.botId, readHostBots(home.bot.hostId))
  if (!shown || !target) {
    return 'missing'
  }
  const page = target.opensFirst ?? options.always
  if (page && !openPage(page)) {
    return 'missing'
  }
  openBotItem(target.panel, shown.item.uid, shown.item.owner.botId)
  return 'opened'
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Takes the ask for an item of `bot`, once, and hands its uid to `open`. */
export function useBotItemOpenRequest(
  bot: BotRef,
  open: (uid: string, ownerBotId?: string) => void
): void {
  const current = useSyncExternalStore(subscribe, () => request)
  const pending = current?.bot === botRefKey(bot) ? current : null
  useEffect(() => {
    if (pending && request === pending) {
      request = null
      announce()
      open(pending.uid, pending.ownerBotId)
    }
  }, [pending, open])
}

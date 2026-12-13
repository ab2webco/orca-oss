import { activeNotificationsById } from './native-notification-lifecycle'

/** What a shown notification was about, for retiring it without knowing its id. */
export type ShownNotificationSubject = {
  paneKey?: string
  /** The structured chat whose prompt (approval or question) this notification announced. */
  promptSessionId?: string
}

/** The prompt session a dispatch announced; upstream's window sends `structuredOrigin`, our type omits it. */
export function shownNotificationSubject(args: {
  paneKey?: string
  structuredOrigin?: unknown
}): ShownNotificationSubject {
  const origin = args.structuredOrigin as
    | { sessionId?: unknown; cause?: { kind?: unknown } }
    | undefined
  const promptSessionId =
    origin?.cause?.kind === 'prompt' && typeof origin.sessionId === 'string'
      ? origin.sessionId
      : undefined
  return {
    ...(typeof args.paneKey === 'string' && args.paneKey ? { paneKey: args.paneKey } : {}),
    ...(promptSessionId ? { promptSessionId } : {})
  }
}

/** Closes every shown notification `matches` picks, telling `onRetired` each id; returns how many. */
export function retireShownNotifications(
  matches: (subject: ShownNotificationSubject, id: string) => boolean,
  onRetired: (id: string) => void
): number {
  let retired = 0
  for (const [id, entry] of activeNotificationsById) {
    if (!matches(entry.subject ?? {}, id)) {
      continue
    }
    entry.notification.close()
    entry.release()
    onRetired(id)
    retired += 1
  }
  return retired
}

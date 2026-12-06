import type { RuntimeClient } from '../runtime-client'
import { stripLeadingAgentTitleDecorationOrEmpty } from '../../shared/agent-title-decoration'

/** Where the project's lead pane is, as the person sees it: its tab and its worktree (ORCA-717). */
export type GameLeadPlace = { tab: string | null; worktree: string | null }

const folderOf = (path: unknown): string | null =>
  typeof path === 'string' ? (path.split(/[\\/]/).findLast((part) => part !== '') ?? null) : null

function placeOf(result: unknown): GameLeadPlace | null {
  const terminal = (result as { terminal?: unknown } | null)?.terminal as
    | { title?: unknown; worktreePath?: unknown }
    | undefined
  if (!terminal || typeof terminal !== 'object') {
    return null
  }
  // Why stripped: the tab shows the agent's icon, not the spinner glyph its title carries.
  const title =
    typeof terminal.title === 'string'
      ? stripLeadingAgentTitleDecorationOrEmpty(terminal.title).trim()
      : ''
  const place = {
    tab: title === '' ? null : title,
    worktree: folderOf(terminal.worktreePath)
  }
  return place.tab === null && place.worktree === null ? null : place
}

/** The lead pane's place, or null when the host cannot say; the handle alone still names it. */
export async function readGameLeadPlace(
  client: RuntimeClient,
  handle: string
): Promise<GameLeadPlace | null> {
  return client
    .call<unknown>('terminal.show', { terminal: handle })
    .then((response) => placeOf(response.result))
    .catch(() => null)
}

export function gameLeadPlaceText(place: GameLeadPlace | null | undefined, handle: string): string {
  const parts = [
    ...(place?.tab ? [`tab "${place.tab}"`] : []),
    ...(place?.worktree ? [`worktree ${place.worktree}`] : [])
  ]
  return parts.length === 0 ? handle : `${parts.join(' in ')}, ${handle}`
}

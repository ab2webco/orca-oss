import type { NativeChatPaneStatusLine } from '../../../../shared/native-chat-pane-status-line'

export type NativeChatComposerFooterInput = {
  hostLabel: string | null
  folderPath: string | null
  live: NativeChatPaneStatusLine | null
  /** The live account's email; null when the pane runs from the shared home or has not reported. */
  accountLabel: string | null
}

function folderName(path: string | null): string | null {
  const parts = path?.split(/[\\/]/).filter(Boolean)
  return parts?.at(-1) ?? null
}

function percent(value: number): string {
  return `${Math.round(value)}%`
}

/** The footer's parts in order: machine · folder · ctx · account · quota. A part nobody reported is left out. */
export function nativeChatComposerFooterParts(input: NativeChatComposerFooterInput): string[] {
  const parts: string[] = []
  if (input.hostLabel) {
    parts.push(input.hostLabel)
  }
  const folder = folderName(input.folderPath)
  if (folder) {
    parts.push(folder)
  }
  const live = input.live
  if (live?.contextPercent != null) {
    parts.push(`ctx ${percent(live.contextPercent)}`)
  }
  if (input.accountLabel) {
    parts.push(input.accountLabel)
  }
  const quota = [
    live?.fiveHourPercent != null ? `5h ${percent(live.fiveHourPercent)}` : null,
    live?.sevenDayPercent != null ? `7d ${percent(live.sevenDayPercent)}` : null
  ].filter((part): part is string => part !== null)
  if (quota.length > 0) {
    parts.push(quota.join(' / '))
  }
  return parts
}

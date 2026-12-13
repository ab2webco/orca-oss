import type { NativeChatPaneStatusLine } from '../../../../shared/native-chat-pane-status-line'

export type NativeChatComposerFooterInput = {
  hostLabel: string | null
  folderPath: string | null
  live: NativeChatPaneStatusLine | null
  /** The live account's email; null when the pane runs from the shared home or has not reported. */
  accountLabel: string | null
}

export type NativeChatQuotaWindow = { key: '5h' | '7d'; percent: number }

export type NativeChatComposerFooterModel = {
  hostLabel: string | null
  folderName: string | null
  folderPath: string | null
  contextPercent: number | null
  account: { email: string; initials: string } | null
  quota: NativeChatQuotaWindow[]
}

function folderName(path: string | null): string | null {
  const parts = path?.split(/[\\/]/).filter(Boolean)
  return parts?.at(-1) ?? null
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)))
}

/** Two letters from the email's local part: fabian.altahona@… → FA, dev@… → DE. */
export function accountInitials(email: string): string {
  const local = email.split('@')[0] ?? ''
  const words = local.split(/[._+-]+/).filter(Boolean)
  const letters =
    words.length >= 2 ? `${words[0][0]}${words[1][0]}` : (words[0] ?? email).slice(0, 2)
  return letters.toUpperCase()
}

/** What the footer draws; a piece nobody reported is null or left out. */
export function nativeChatComposerFooterModel(
  input: NativeChatComposerFooterInput
): NativeChatComposerFooterModel {
  const live = input.live
  const quota: NativeChatQuotaWindow[] = []
  if (live?.fiveHourPercent != null) {
    quota.push({ key: '5h', percent: clampPercent(live.fiveHourPercent) })
  }
  if (live?.sevenDayPercent != null) {
    quota.push({ key: '7d', percent: clampPercent(live.sevenDayPercent) })
  }
  return {
    hostLabel: input.hostLabel,
    folderName: folderName(input.folderPath),
    folderPath: input.folderPath,
    contextPercent: live?.contextPercent != null ? clampPercent(live.contextPercent) : null,
    account: input.accountLabel
      ? { email: input.accountLabel, initials: accountInitials(input.accountLabel) }
      : null,
    quota
  }
}

export function isNativeChatComposerFooterEmpty(model: NativeChatComposerFooterModel): boolean {
  return (
    !model.hostLabel &&
    !model.folderName &&
    model.contextPercent === null &&
    !model.account &&
    model.quota.length === 0
  )
}

import { translate } from '@/i18n/i18n'
import { stripScrollbackAnsi } from './native-chat-scrape-fallback'

export type NativeChatPlanMenuOption = {
  /** The digit Claude Code's menu takes to pick this row. */
  key: string
  /** `feedback` rows reject the plan (the TUI then takes typed feedback or goes back to planning). */
  kind: 'approve' | 'feedback'
  label: string
}

export type NativeChatPlanMenu = { options: NativeChatPlanMenuOption[] }

const OPTION_ROW = /^(?:❯\s*)?(\d{1,2})\.\s*(\S.*)$/

/** The plan-approval menu Claude Code draws after ExitPlanMode (read on 2.1.345 and the older four-option menu). */
export function readPlanMenuFromScreen(
  screen: string | null | undefined
): NativeChatPlanMenu | null {
  if (!screen) {
    return null
  }
  const lines = stripScrollbackAnsi(screen).split('\n')
  // Why the last: a plan can quote the question; the live menu is the lowest one on screen.
  let anchor = -1
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (lines[index].replace(/\s+/g, '').toLowerCase().includes('wouldyouliketoproceed')) {
      anchor = index
      break
    }
  }
  if (anchor === -1) {
    return null
  }
  const options: NativeChatPlanMenuOption[] = []
  for (const line of lines.slice(anchor + 1)) {
    const text = line.trim()
    if (text === '') {
      continue
    }
    const match = OPTION_ROW.exec(text)
    if (!match) {
      break
    }
    const label = match[2].trim()
    const compact = label.replace(/\s+/g, '').toLowerCase()
    options.push({
      key: match[1],
      kind: compact.includes('tellclaude') || compact.startsWith('no,') ? 'feedback' : 'approve',
      label
    })
  }
  return options.some((option) => option.kind === 'approve') ? { options } : null
}

/** What the row does, in the card's words; a row this does not know keeps Claude Code's own text. */
export function planMenuOptionLabel(option: NativeChatPlanMenuOption): string {
  const compact = option.label.replace(/\s+/g, '').toLowerCase()
  if (option.kind === 'feedback') {
    return compact.includes('tellclaude')
      ? translate('components.native-chat.approval.requestChanges', 'Request changes')
      : translate('components.native-chat.approval.keepPlanning', 'Keep planning')
  }
  if (compact.includes('clearcontext')) {
    return translate(
      'components.native-chat.approval.approveClearAccept',
      'Approve, clear context and accept edits'
    )
  }
  if (compact.includes('automode')) {
    return translate('components.native-chat.approval.approveAuto', 'Approve and use auto mode')
  }
  if (compact.includes('manuallyapprove')) {
    return translate(
      'components.native-chat.approval.approveManual',
      'Approve, then review each edit'
    )
  }
  if (compact.includes('acceptedits')) {
    return translate('components.native-chat.approval.approveAccept', 'Approve and accept edits')
  }
  return option.label
}

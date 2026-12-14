import { translate } from '@/i18n/i18n'

const KEY = 'components.native-chat.tuiDialog.codexHooks'
const NEW_OR_CHANGED = /^(\d+) hooks? (?:is|are) new or changed\.$/

// Why: the card is Orca's UI, so Codex 0.177.4's known lines read in the person's language; a line
// Orca does not recognize keeps Codex's text. The keys sent come from the row, never this label.
const KNOWN_LINES: Record<string, () => string> = {
  'Hooks need review': () => translate(`${KEY}.title`, 'Hooks need review'),
  'Hooks can run outside the sandbox after you trust them.': () =>
    translate(`${KEY}.outsideSandbox`, 'Hooks can run outside the sandbox after you trust them.'),
  'Trust all and continue': () => translate(`${KEY}.trustAll`, 'Trust all and continue'),
  "Continue without trusting (hooks won't run)": () =>
    translate(`${KEY}.continueWithoutTrust`, "Continue without trusting (hooks won't run)")
}

/** A line of Codex's "Hooks need review" dialog in the UI language, or Codex's own text if unknown. */
export function codexHooksDialogText(line: string): string {
  const known = KNOWN_LINES[line]
  if (known) {
    return known()
  }
  const changed = NEW_OR_CHANGED.exec(line)
  if (changed) {
    const count = Number(changed[1])
    return count === 1
      ? translate(`${KEY}.newOrChanged_one`, '{{count}} hook is new or changed.', { count })
      : translate(`${KEY}.newOrChanged_other`, '{{count}} hooks are new or changed.', { count })
  }
  return line
}

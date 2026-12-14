import { translate } from '@/i18n/i18n'
import { isRemoteRuntimePtyId } from '@/runtime/runtime-terminal-inspection'
import type { getSettingsForAgentTabRuntimeOwner } from '@/lib/agent-paste-draft'
import { quoteWithBackslashEscapes } from '../../../../shared/backslash-escaped-quote'

export type NativeChatResolvedTarget = {
  ptyId: string
  settings: ReturnType<typeof getSettingsForAgentTabRuntimeOwner>
}

/** Upper bound for clipboard text pulled into the composer via Cmd/Ctrl+V, so a
 *  pathological clipboard can't stall the round-trip. */
export const NATIVE_CHAT_CONTEXT_PASTE_MAX_BYTES = 16 * 1024 * 1024

export function nativeChatComposerPlaceholder(
  hasPty: boolean,
  canSend: boolean,
  narrow = false
): string {
  if (!hasPty) {
    return translate(
      'components.native-chat.composer.noPty',
      'No live terminal — toggle back to reconnect.'
    )
  }
  if (!canSend) {
    return translate('components.native-chat.composer.locked', 'Input is held by another device.')
  }
  if (narrow) {
    return translate('components.native-chat.composer.placeholderShort', 'Ask anything')
  }
  return translate(
    'components.native-chat.composer.placeholder',
    'Ask anything, @ to reference files, / for commands'
  )
}

export function nativeChatComposerTargetIsRemote(ptyId: string | null): boolean {
  return ptyId !== null && isRemoteRuntimePtyId(ptyId)
}

export function formatNativeChatFileReference(filePath: string): string {
  return /\s/.test(filePath) ? `@${quoteWithBackslashEscapes(filePath)}` : `@${filePath}`
}

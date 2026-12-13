import type { ReactNode, RefObject } from 'react'
import { Platform, Pressable, View } from 'react-native'
import { TextInput } from '../theme/dynamic-type-text'
import { ArrowUp } from 'lucide-react-native'
import { colors } from '../theme/mobile-theme'
import { getTerminalCommandKeyboardType } from '../terminal/terminal-keyboard-type'
import { mobileSessionCommandInputStyles as styles } from './mobile-session-command-input-styles'

type MobileTerminalCommandInputBarProps = {
  readonly inputRef: RefObject<TextInput | null>
  readonly value: string
  readonly onChangeText: (text: string) => void
  readonly canCompose: boolean
  readonly canSend: boolean
  readonly autocompleteEnabled: boolean
  readonly onSend: () => void
  // The image and mic actions, placed between the field and the send button.
  readonly children: ReactNode
}

export function MobileTerminalCommandInputBar({
  inputRef,
  value,
  onChangeText,
  canCompose,
  canSend,
  autocompleteEnabled,
  onSend,
  children
}: MobileTerminalCommandInputBarProps) {
  return (
    <View style={styles.inputBar}>
      <TextInput
        ref={inputRef}
        // Why: Android caches IME inputType at mount, so toggling autocomplete must remount there; iOS updates in place.
        key={
          Platform.OS === 'android'
            ? autocompleteEnabled
              ? 'cmd-input-ac-on'
              : 'cmd-input-ac-off'
            : 'cmd-input'
        }
        style={styles.textInput}
        value={value}
        // Why: iOS kills active dictation/IME if JS writes a value differing from native text; store raw, normalize at send.
        onChangeText={onChangeText}
        placeholder="Type a command…"
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        autoCorrect={autocompleteEnabled}
        spellCheck={autocompleteEnabled}
        smartInsertDelete={false}
        // Why: not autofill content, but keyboard must stay default so non-Latin IMEs remain selectable.
        autoComplete="off"
        keyboardType={getTerminalCommandKeyboardType(Platform.OS, autocompleteEnabled)}
        // Why: only the send button sends (ORCA-1663). A Return from the keyboard, its Send key
        // beside the dictation mic, or a dictated new line sent long drafts cut mid-sentence.
        returnKeyType="default"
        submitBehavior="submit"
        // Why: composing is local — an outage must not lock the field or discard typed text (#6713).
        editable={canCompose}
      />
      {children}
      <Pressable
        style={[styles.sendButton, !canSend && styles.sendButtonDisabled]}
        disabled={!canSend}
        onPress={onSend}
        accessibilityLabel="Send command"
      >
        <ArrowUp size={18} color={colors.textSecondary} strokeWidth={2.5} />
      </Pressable>
    </View>
  )
}

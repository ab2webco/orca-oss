import { memo, useState } from 'react'
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import {
  ChevronLeft,
  ExternalLink,
  LogIn,
  ShieldAlert,
  SquareTerminal,
  X
} from 'lucide-react-native'
import { isTuiDialogKind } from '../../../src/shared/native-chat-tui-dialog'
import type { ChatTuiPanel, ChatTuiPanelRow } from '../../../src/shared/native-chat-tui-panel'
import { Text, TextInput } from '../theme/dynamic-type-text'
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '../theme/mobile-theme'
import type { MobileNativeChatTuiScreenControl } from './use-mobile-native-chat-tui-screen'

const STATUS_LABELS = {
  connected: 'Connected',
  disabled: 'Disabled',
  failed: 'Failed',
  attention: 'Needs attention'
} as const

// Why: this choice opens Codex's hook table, which only the terminal can drive (ORCA-1734).
const isTerminalOnlyRow = (kind: string, row: ChatTuiPanelRow): boolean =>
  kind === 'codexHooksDialog' && row.label === 'Review hooks'

function cardTitle(panel: ChatTuiPanel): string {
  return panel.kind === 'signedOut' ? "Claude isn't signed in in this pane." : panel.title
}

/** What Claude Code shows on the pane and waits on, with its own choices (ORCA-1708). */
function MobileNativeChatTuiCardImpl({
  control
}: {
  control: MobileNativeChatTuiScreenControl
}): React.JSX.Element {
  const { panel, busy } = control
  const [code, setCode] = useState('')
  const dialog = isTuiDialogKind(panel.kind)
  const signIn = panel.kind === 'login' || panel.kind === 'signedOut'
  const Icon = signIn ? LogIn : ShieldAlert
  const submitCode = (): void => {
    if (code.trim()) {
      control.submitText(code.trim())
      setCode('')
    }
  }
  const showMore = (direction: 'above' | 'below', count: number): React.JSX.Element => (
    <Pressable
      style={({ pressed }) => [styles.more, pressed && styles.pressed]}
      disabled={busy}
      onPress={() => control.showMore(direction)}
    >
      <Text style={styles.moreText}>{`Show ${count} more`}</Text>
    </Pressable>
  )
  return (
    <View style={styles.card} testID="mobile-native-chat-tui-screen">
      <View style={styles.header}>
        {panel.back ? (
          <Pressable
            accessibilityLabel="Back"
            hitSlop={8}
            disabled={busy}
            onPress={control.back}
            style={styles.iconButton}
          >
            <ChevronLeft size={18} color={colors.textSecondary} strokeWidth={2} />
          </Pressable>
        ) : (
          <Icon size={16} color={colors.accentBlue} strokeWidth={2} />
        )}
        <Text style={styles.title} numberOfLines={3}>
          {cardTitle(panel)}
        </Text>
        {dialog || panel.kind === 'signedOut' ? null : (
          <Pressable
            accessibilityLabel={panel.kind === 'login' ? 'Cancel' : 'Close'}
            hitSlop={8}
            disabled={busy}
            onPress={control.close}
            style={styles.iconButton}
          >
            <X size={18} color={colors.textSecondary} strokeWidth={2} />
          </Pressable>
        )}
      </View>
      {panel.kind === 'tuiMenu' ? (
        <Text style={styles.detail}>Claude is waiting on this menu.</Text>
      ) : null}
      {panel.subtitle ? <Text style={styles.detail}>{panel.subtitle}</Text> : null}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {panel.body.length > 0 ? <Text style={styles.body}>{panel.body.join('\n')}</Text> : null}
        {panel.fields.map((field) => (
          <Text key={field.label} style={styles.body}>
            {`${field.label}: ${field.value}`}
          </Text>
        ))}
        {panel.moreAbove > 0 ? showMore('above', panel.moreAbove) : null}
        {panel.rows.map((row) =>
          isTerminalOnlyRow(panel.kind, row) ? (
            <Pressable key={row.key} style={styles.row} onPress={control.openTerminal}>
              <Text style={styles.rowLabel}>Review in terminal</Text>
            </Pressable>
          ) : (
            <Pressable
              key={row.key}
              accessibilityState={{ selected: row.selected, disabled: busy }}
              disabled={busy}
              onPress={() => control.choose(row)}
              style={({ pressed }) => [
                styles.row,
                row.selected && styles.rowSelected,
                pressed && styles.pressed
              ]}
            >
              {row.heading ? <Text style={styles.heading}>{row.heading}</Text> : null}
              <Text style={styles.rowLabel}>{row.label}</Text>
              {row.detail || row.status ? (
                <Text style={styles.rowDetail} numberOfLines={3}>
                  {[row.status ? STATUS_LABELS[row.status] : null, row.detail]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              ) : null}
            </Pressable>
          )
        )}
        {panel.moreBelow > 0 ? showMore('below', panel.moreBelow) : null}
        {panel.empty ? <Text style={styles.detail}>{panel.empty}</Text> : null}
      </ScrollView>
      {panel.url ? (
        <Pressable
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
          onPress={() => void Linking.openURL(panel.url ?? '')}
        >
          <ExternalLink size={14} color={colors.textPrimary} strokeWidth={2} />
          <Text style={styles.buttonText}>Open the sign-in page</Text>
        </Pressable>
      ) : null}
      {panel.input ? (
        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            value={code}
            onChangeText={setCode}
            placeholder="Paste the code from the sign-in page"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={submitCode}
          />
          <Pressable
            style={[styles.button, styles.buttonPrimary, (busy || !code.trim()) && styles.disabled]}
            disabled={busy || !code.trim()}
            onPress={submitCode}
          >
            <Text style={[styles.buttonText, styles.buttonTextPrimary]}>Sign in</Text>
          </Pressable>
        </View>
      ) : null}
      <View style={styles.footer}>
        {panel.kind === 'signedOut' ? (
          <Pressable
            style={[styles.button, styles.buttonPrimary, busy && styles.disabled]}
            disabled={busy}
            onPress={() => control.submitText('/login')}
          >
            <Text style={[styles.buttonText, styles.buttonTextPrimary]}>Sign in</Text>
          </Pressable>
        ) : null}
        <Pressable
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
          onPress={control.openTerminal}
        >
          <SquareTerminal size={14} color={colors.textPrimary} strokeWidth={2} />
          <Text style={styles.buttonText}>Open in terminal</Text>
        </Pressable>
      </View>
    </View>
  )
}

export const MobileNativeChatTuiCard = memo(MobileNativeChatTuiCardImpl)

const styles = StyleSheet.create({
  card: {
    marginHorizontal: spacing.lg,
    marginVertical: spacing.sm,
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgPanel
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  iconButton: { alignItems: 'center', justifyContent: 'center' },
  title: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: typography.bodySize,
    fontWeight: '600'
  },
  detail: { color: colors.textSecondary, fontSize: typography.metaSize },
  scroll: { flexGrow: 0, maxHeight: 300 },
  scrollContent: { gap: spacing.xs },
  body: {
    color: colors.textSecondary,
    fontSize: typography.metaSize,
    lineHeight: typography.metaSize + 5
  },
  row: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgRaised
  },
  rowSelected: { borderColor: colors.accentBlue },
  heading: { color: colors.textMuted, fontSize: typography.metaSize, fontWeight: '600' },
  rowLabel: { color: colors.textPrimary, fontSize: typography.bodySize },
  rowDetail: { color: colors.textSecondary, fontSize: typography.metaSize },
  more: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', paddingHorizontal: spacing.md },
  moreText: { color: colors.accentBlue, fontSize: typography.metaSize, fontWeight: '600' },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  input: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.input,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgRaised,
    color: colors.textPrimary,
    fontSize: typography.bodySize
  },
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  button: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgRaised
  },
  buttonPrimary: { backgroundColor: colors.accentBlue, borderColor: colors.accentBlue },
  buttonText: { color: colors.textPrimary, fontSize: typography.bodySize, fontWeight: '600' },
  buttonTextPrimary: { color: colors.onAccent },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.5 }
})

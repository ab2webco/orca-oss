import { KeyRound } from 'lucide-react-native'
import { StyleSheet, View } from 'react-native'
import { Text } from '../theme/dynamic-type-text'
import { colors, radii, spacing, typography } from '../theme/mobile-theme'
import type { ClaudeTokenAccountStatus, ClaudeTokenTone } from './claude-token-account'

const TONE: Record<ClaudeTokenTone, string> = {
  positive: colors.statusGreen,
  negative: colors.statusRed,
  neutral: colors.textSecondary
}

/** The desktop's outline "Token" badge beside the account's email. */
export function ClaudeTokenBadge() {
  return (
    <View style={styles.badge}>
      <Text style={styles.badgeLabel}>Token</Text>
    </View>
  )
}

/** Under the usage bars: a token account's own status, and why its usage is unknown. */
export function ClaudeAccountRowNotice({
  token,
  usageUnknown
}: {
  token: ClaudeTokenAccountStatus | null
  /** From usageUnknownReason: a short reason, never the host's raw error. */
  usageUnknown: string | null
}) {
  if (!token) {
    // Why not red: an unknown figure is not a failure, and Home and token rows draw it muted.
    return usageUnknown ? (
      <Text style={styles.meta} numberOfLines={2}>
        {usageUnknown}
      </Text>
    ) : null
  }
  return (
    <View style={styles.block}>
      <View style={styles.checkRow}>
        <KeyRound size={12} color={TONE[token.tone]} />
        <Text style={[styles.meta, token.tone === 'negative' && styles.negative]} numberOfLines={2}>
          {token.check}
        </Text>
      </View>
      {/* Why two texts in a wrapping row: at 320 the saved date moves whole to a second line. */}
      <View style={styles.termRow}>
        <Text
          style={[styles.meta, token.term.soon && styles.soon]}
        >{`${token.term.expiry} ·`}</Text>
        <Text style={[styles.meta, token.term.soon && styles.soon]}>{token.term.saved}</Text>
      </View>
      {/* Why shown for a token account too: without it every bar on a token host is a bare dash. */}
      {usageUnknown ? (
        <Text style={styles.meta} numberOfLines={2}>
          {usageUnknown}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  badge: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.textMuted,
    borderRadius: radii.row,
    paddingHorizontal: 5
  },
  badgeLabel: {
    fontSize: typography.metaSize,
    fontWeight: '500',
    color: colors.textSecondary
  },
  block: {
    gap: 2
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  termRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: spacing.xs
  },
  meta: {
    flexShrink: 1,
    fontSize: typography.metaSize,
    color: colors.textSecondary
  },
  negative: {
    color: colors.statusRed
  },
  soon: {
    color: colors.statusAmber
  }
})

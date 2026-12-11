import { Pressable, StyleSheet, View } from 'react-native'
import { ChevronRight } from 'lucide-react-native'
import { Text } from '../theme/dynamic-type-text'
import { colors, radii, spacing, typography } from '../theme/mobile-theme'
import { GameInboxPlaceholder, gameInboxListStyles } from '../game-inbox/GameInboxList'
import { teamCardWordsOf } from '../team-drawer/team-card-words'
import { TEAM_STATUS_ROLE, useTeamTones } from '../team-drawer/team-status-tone'
import { HostTeamAvatar } from './HostTeamAvatar'
import { hostPortraitSceneOf } from './host-team-portrait'
import type { HostLeadEntry } from './host-team-model'
import { HostTeamSkeleton } from './HostTeamSkeleton'
import type { HostLeads } from './use-host-leads'

type Props = {
  leads: HostLeads
  connected: boolean
  hostName: string
  now: number
  onOpenLead: (entry: HostLeadEntry) => void
  onShowWorkspaces: () => void
}

/** A lead as one compact row: who, a few words on its state and its project; the tap opens its terminal. */
function HostLeadRow(args: { entry: HostLeadEntry; now: number; onOpen: () => void }) {
  const { entry, now, onOpen } = args
  const { lead, project } = entry
  const words = teamCardWordsOf(entry.view.locale)
  const tone = useTeamTones()[TEAM_STATUS_ROLE[lead.status]]
  // Why: an unnamed lead is "Lead", which the tag already says, as on the desktop card.
  const name = lead.name.trim().toLowerCase() === words.lead.toLowerCase() ? null : lead.name
  const status = lead.ownerAsk ? words.condition.waiting : words.condition[lead.condition]
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`Lead ${lead.name}${project ? `, ${project}` : ''}`}
      accessibilityHint="Opens its terminal with the Team"
    >
      <HostTeamAvatar
        name={name ?? words.lead}
        role="lead"
        scene={hostPortraitSceneOf(entry.view.scene, now)}
      />
      <View style={styles.middle}>
        <View style={styles.top}>
          {name ? (
            <Text style={styles.name} numberOfLines={1}>
              {name}
            </Text>
          ) : null}
          <Text style={styles.tag}>{words.lead}</Text>
        </View>
        <View style={styles.statusLine}>
          <View style={[styles.dot, { backgroundColor: tone }]} />
          <Text
            style={[styles.status, lead.status === 'attention' && { color: tone }]}
            numberOfLines={1}
          >
            {status}
          </Text>
        </View>
      </View>
      {project ? (
        <Text style={styles.project} numberOfLines={1}>
          {project}
        </Text>
      ) : null}
      <ChevronRight size={16} color={colors.textMuted} />
    </Pressable>
  )
}

/** The host's leads under its questions, each opening its terminal with the Team; else why not, and what to do. */
export function HostTeamLeads(props: Props) {
  const { leads, connected, hostName, now, onOpenLead, onShowWorkspaces } = props
  const host = hostName || 'this computer'
  const { state, entries } = leads
  if (state.kind === 'loading') {
    return <HostTeamSkeleton label={connected ? 'Reading the team…' : 'Connecting…'} />
  }
  if (state.kind === 'unsupported') {
    return (
      <GameInboxPlaceholder
        text={`The Orca on ${host} is older than the phone's Team view. Update it to see its leads here.`}
        action={{ label: 'Show workspaces', onPress: onShowWorkspaces }}
      />
    )
  }
  if (state.kind === 'error') {
    return (
      <GameInboxPlaceholder
        text={`Could not read the team — ${state.message}`}
        error
        action={{ label: 'Retry', onPress: leads.refresh }}
      />
    )
  }
  if (entries.length === 0) {
    return (
      <GameInboxPlaceholder
        text={`No lead is running on ${host}. Open a project, then + › Start fresh lead.`}
        action={{ label: 'Choose a project', onPress: onShowWorkspaces }}
      />
    )
  }
  return (
    <View style={gameInboxListStyles.section}>
      <Text style={gameInboxListStyles.sectionHeading}>
        {entries.length === 1 ? 'Lead' : `Leads · ${entries.length}`}
      </Text>
      <View>
        {entries.map((entry) => (
          <HostLeadRow key={entry.key} entry={entry} now={now} onOpen={() => onOpenLead(entry)} />
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  // Why the negative margin: the avatar lines up with the heading, as the member rows do.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginHorizontal: -spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radii.card
  },
  pressed: {
    backgroundColor: colors.bgRaised
  },
  middle: {
    flex: 1,
    gap: 2
  },
  top: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.sm
  },
  name: {
    flexShrink: 1,
    color: colors.textPrimary,
    fontSize: typography.bodySize,
    fontWeight: '600'
  },
  tag: {
    color: colors.textMuted,
    fontSize: typography.metaSize
  },
  statusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5
  },
  status: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: typography.metaSize + 1
  },
  project: {
    maxWidth: '35%',
    color: colors.textMuted,
    fontSize: typography.metaSize
  }
})

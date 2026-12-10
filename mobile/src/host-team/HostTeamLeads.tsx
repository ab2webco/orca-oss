import { Pressable, StyleSheet, View } from 'react-native'
import { Text } from '../theme/dynamic-type-text'
import { colors, radii } from '../theme/mobile-theme'
import { GameInboxPlaceholder, gameInboxListStyles } from '../game-inbox/GameInboxList'
import { TeamLeadCardView } from '../team-drawer/TeamLeadCards'
import { teamCardWordsOf } from '../team-drawer/team-card-words'
import type { HostLeadEntry } from './host-team-model'
import { HostTeamSkeleton } from './HostTeamSkeleton'
import type { HostLeads } from './use-host-leads'

type Props = {
  leads: HostLeads
  connected: boolean
  hostName: string
  onOpenLead: (entry: HostLeadEntry) => void
  onShowWorkspaces: () => void
}

/** The host's leads under its questions, each opening its terminal with the Team; else why not, and what to do. */
export function HostTeamLeads({ leads, connected, hostName, onOpenLead, onShowWorkspaces }: Props) {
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
      {entries.map((entry) => (
        <Pressable
          key={entry.key}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          onPress={() => onOpenLead(entry)}
          accessibilityRole="button"
          accessibilityLabel={`Lead ${entry.lead.name}${entry.project ? `, ${entry.project}` : ''}`}
          accessibilityHint="Opens its terminal with the Team"
        >
          <TeamLeadCardView
            lead={entry.lead}
            memberCount={entry.view.members.length}
            hostName={hostName}
            side={entry.project}
            words={teamCardWordsOf(entry.view.locale)}
          />
        </Pressable>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    borderRadius: radii.card
  },
  pressed: {
    opacity: 0.7,
    backgroundColor: colors.bgRaised
  }
})

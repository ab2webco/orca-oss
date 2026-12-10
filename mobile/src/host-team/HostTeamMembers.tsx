import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Text } from '../theme/dynamic-type-text'
import { colors } from '../theme/mobile-theme'
import { gameInboxListStyles } from '../game-inbox/GameInboxList'
import { hostLastSeenLabel } from '../hosts/host-last-seen'
import { TeamMemberCard } from '../team-drawer/TeamMemberCard'
import type { TeamMemberRow } from '../team-drawer/team-drawer-model'
import { teamCardWordsOf } from '../team-drawer/team-card-words'
import type { SupportedUiLocale } from '../../../src/shared/ui-locale'
import type { HostMemberGroup } from './host-member-groups'

type Props = {
  groups: HostMemberGroup[]
  /** This computer's name, for the group of members running on it. */
  hostName: string
  now: number
  locale: SupportedUiLocale
  onAnswer: () => void
  onOpenLink: (url: string) => void
  onOpenTerminal: (terminal: NonNullable<TeamMemberRow['terminal']>) => void
}

/** Every lead's members by the machine they run on, as the desktop's Team view groups them. */
export function HostTeamMembers({ groups, hostName, now, locale, ...props }: Props) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const words = teamCardWordsOf(locale)
  return (
    <>
      {groups.map((group) => {
        const name = group.host ?? (hostName || 'This computer')
        const seen = group.offline ? hostLastSeenLabel(group.offline.lastSeenAt ?? undefined) : null
        return (
          <View key={group.host ?? ''} style={gameInboxListStyles.section}>
            <Text style={gameInboxListStyles.sectionHeading}>
              {`${name} · ${group.members.length}`}
              {group.offline ? (
                <Text style={styles.offline}>{` · Offline${seen ? `, ${seen}` : ''}`}</Text>
              ) : null}
            </Text>
            {group.members.map((member) => (
              <TeamMemberCard
                key={member.key}
                member={member}
                hostName={hostName}
                now={now}
                words={words}
                expanded={expanded === member.key}
                inHostGroup
                onToggle={() => setExpanded(expanded === member.key ? null : member.key)}
                {...props}
              />
            ))}
          </View>
        )
      })}
    </>
  )
}

const styles = StyleSheet.create({
  offline: {
    color: colors.statusAmber
  }
})

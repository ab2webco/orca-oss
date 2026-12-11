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
import type { PairedHost } from './host-peer-fingerprint'

type Props = {
  groups: HostMemberGroup[]
  /** This computer's name, for the group of members running on it. */
  hostName: string
  now: number
  locale: SupportedUiLocale
  /** A waiting member's row and Answer button: its question in Needs you, else the Inbox. */
  onAnswer: (member: TeamMemberRow) => void
  onOpenLink: (url: string) => void
  onOpenTerminal: (terminal: NonNullable<TeamMemberRow['terminal']>) => void
  /** The phone's own paired hosts, by key fingerprint. */
  pairedHosts: ReadonlyMap<string, PairedHost>
  onOpenPaired: (hostId: string, remote: { handle: string; worktreeId: string }) => void
  /** Pairs the phone with a host it is not paired with yet. */
  onPair: (host: string) => void
}

/** Opens a paired-host member through the phone's pairing with that host; null when it cannot. */
function pairedOpenOf(
  member: TeamMemberRow,
  pairedHosts: ReadonlyMap<string, PairedHost>,
  open: Props['onOpenPaired']
): (() => void) | null {
  const remote = member.remoteTerminal
  const host = remote ? pairedHosts.get(remote.peerFingerprint) : undefined
  const worktreeId = remote?.worktreeId
  return remote && host && worktreeId
    ? () => open(host.id, { handle: remote.handle, worktreeId })
    : null
}

/** Every lead's members by the machine they run on, as the desktop's Team view groups them. */
export function HostTeamMembers(allProps: Props) {
  const { groups, hostName, now, locale, pairedHosts, onOpenPaired, onPair, onAnswer, ...props } =
    allProps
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
                onOpenRemote={pairedOpenOf(member, pairedHosts, onOpenPaired)}
                onPair={member.host ? () => onPair(member.host as string) : null}
                onToggle={() => setExpanded(expanded === member.key ? null : member.key)}
                onAnswer={() => onAnswer(member)}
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

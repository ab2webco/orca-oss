import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Text } from '../theme/dynamic-type-text'
import { colors } from '../theme/mobile-theme'
import { gameInboxListStyles } from '../game-inbox/GameInboxList'
import { hostLastSeenLabel } from '../hosts/host-last-seen'
import { deviceUiLocale } from '../locale/device-ui-locale'
import { hostScreenWordsOf } from '../locale/host-screen-words'
import type { TeamMemberRow } from '../team-drawer/team-drawer-model'
import { teamCardWordsOf } from '../team-drawer/team-card-words'
import type { SupportedUiLocale } from '../../../src/shared/ui-locale'
import type { HostMemberGroup } from './host-member-groups'
import type { PairedHost } from './host-peer-fingerprint'
import { HostMemberRow } from './HostMemberRow'
import type { SceneDefinition } from '../../../resources/claude-plugins/orca-game/hooks/scenes/scene-definition'

type Props = {
  groups: HostMemberGroup[]
  /** This computer's name, for the group of members running on it. */
  hostName: string
  now: number
  locale: SupportedUiLocale
  /** Opens the Inbox, the one home of the members' questions. */
  onAnswer: () => void
  onOpenLink: (url: string) => void
  onOpenTerminal: (terminal: NonNullable<TeamMemberRow['terminal']>) => void
  /** The phone's own paired hosts, by key fingerprint. */
  pairedHosts: ReadonlyMap<string, PairedHost>
  onOpenPaired: (hostId: string, remote: { handle: string; worktreeId: string }) => void
  /** Pairs the phone with a host it is not paired with yet. */
  onPair: (host: string) => void
  /** The host's Pixel scene the faces come from; null draws initials. */
  portraitScene: SceneDefinition | null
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

/** Every lead's members by the machine they run on, as compact rows with one open at a time. */
export function HostTeamMembers(allProps: Props) {
  const { groups, hostName, now, locale, pairedHosts, onOpenPaired, onPair, ...props } = allProps
  const [expanded, setExpanded] = useState<string | null>(null)
  const words = teamCardWordsOf(locale)
  return (
    <>
      {groups.map((group) => {
        const name =
          group.host ?? (hostName || hostScreenWordsOf(deviceUiLocale()).thisComputerTitle)
        const seen = group.offline
          ? hostLastSeenLabel(group.offline.lastSeenAt ?? undefined, deviceUiLocale())
          : null
        return (
          <View key={group.host ?? ''} style={gameInboxListStyles.section}>
            <Text style={gameInboxListStyles.sectionHeading}>
              {`${name} · ${group.members.length}`}
              {group.offline ? (
                <Text style={styles.offline}>{` · Offline${seen ? `, ${seen}` : ''}`}</Text>
              ) : null}
            </Text>
            <View>
              {group.members.map((member) => (
                <HostMemberRow
                  key={member.key}
                  member={member}
                  now={now}
                  words={words}
                  expanded={expanded === member.key}
                  onToggle={() => setExpanded(expanded === member.key ? null : member.key)}
                  onOpenRemote={pairedOpenOf(member, pairedHosts, onOpenPaired)}
                  onPair={member.host ? () => onPair(member.host as string) : null}
                  {...props}
                />
              ))}
            </View>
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

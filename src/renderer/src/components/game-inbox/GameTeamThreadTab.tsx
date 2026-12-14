import React from 'react'
import type { GameTeamPost } from '../../../../shared/orchestrator-game-team-thread'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { translate } from '@/i18n/i18n'
import { GameTeamThreadView, type GameTeamThreadPeople } from './GameTeamThreadView'
import type { GameMemberReply } from './game-inbox-threads-client'
import { GameMemberReplyForm } from './GameMemberReplyForm'

const ALL = '__all__'

/** Tickets with a post, the one active last first, so the filter lists live work on top. */
export function gameTeamThreadTicketsOf(posts: readonly GameTeamPost[]): string[] {
  const last = new Map<string, number>()
  posts.forEach((post, index) => {
    if (post.ticket) {
      last.set(post.ticket, index)
    }
  })
  return [...last].sort((a, b) => b[1] - a[1]).map(([ticket]) => ticket)
}

/** The Team thread with a ticket filter: All shows the lead's and the person's words too. */
export function GameTeamThreadTab({
  team,
  people,
  onReply,
  onPost,
  initialTicket = null
}: {
  team: { posts: readonly GameTeamPost[]; fromThreads: boolean }
  people: GameTeamThreadPeople
  onReply: (reply: GameMemberReply) => Promise<void>
  /** The person's words to the lead, about the ticket the filter shows when one is picked. */
  onPost: (post: { text: string; ticket?: string }) => Promise<void>
  /** A ticket to open filtered on, as when a member's Home opens its mail (ORCA-1652). */
  initialTicket?: string | null
}): React.JSX.Element {
  const [ticket, setTicket] = React.useState(initialTicket ?? ALL)
  const tickets = React.useMemo(() => gameTeamThreadTicketsOf(team.posts), [team.posts])
  const shown = React.useMemo(
    () => (ticket === ALL ? team.posts : team.posts.filter((post) => post.ticket === ticket)),
    [team.posts, ticket]
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {tickets.length > 1 ? (
        <div className="shrink-0 px-3 pb-2">
          <Select value={ticket} onValueChange={setTicket}>
            <SelectTrigger
              size="sm"
              className="h-7 max-w-full text-xs"
              aria-label={translate(
                'auto.components.game-inbox.GameTeamThreadTab.filter',
                'Show posts about'
              )}
              data-testid="game-team-thread-filter"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL} className="text-xs">
                {translate('auto.components.game-inbox.GameTeamThreadTab.all', 'Whole team')}
              </SelectItem>
              {tickets.map((one) => (
                <SelectItem key={one} value={one} className="font-mono text-xs">
                  {one}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <GameTeamThreadView
        posts={shown}
        people={people}
        fromThreads={team.fromThreads}
        onReply={onReply}
      />
      <div className="shrink-0 border-t border-border px-3 py-2">
        <GameMemberReplyForm
          id="team-post"
          ticket={ticket === ALL ? '' : ticket}
          label={translate(
            'auto.components.game-inbox.GameTeamThreadTab.postLabel',
            'Your message to the lead, who passes it on'
          )}
          placeholder={
            ticket === ALL
              ? translate('auto.components.game-inbox.GameTeamThreadTab.post', 'Write to the lead')
              : translate(
                  'auto.components.game-inbox.GameTeamThreadTab.postAbout',
                  'To the lead: {{ticket}}',
                  { ticket }
                )
          }
          onReply={(text) => onPost({ text, ...(ticket === ALL ? {} : { ticket }) })}
        />
      </div>
    </div>
  )
}

import React from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { CircleUser, Users } from 'lucide-react'
import type {
  GameTeamAuthor,
  GameTeamPost,
  GameTeamPostKind
} from '../../../../shared/orchestrator-game-team-thread'
import { formatUiRelativeTimeFromDate } from '@/i18n/relative-time-format'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { TeamCardFace } from '@/components/team-panel/TeamCardFace'
import type { TeamScenePortraitSubject } from '@/components/team-scene/team-scene-painter'
import { GameInboxKindTag } from './GameInboxKindTag'
import { GameTeamPrCard } from './GameTeamPrCard'
import { GameTeamMemoryChip } from './GameTeamMemoryChip'
import type { TeamPrRow } from '../../../../shared/team-panel-model-types'
import type { GameMemberReply } from './game-inbox-threads-client'
import { gameTeamPostSubjectOf } from '../../../../shared/orchestrator-game-team-post-subject'
import { gameTeamAuthorOf } from '../../../../shared/orchestrator-game-team-author'
import {
  gameTeamThreadRowsOf,
  type GameTeamThreadRow
} from '../../../../shared/orchestrator-game-team-thread-rows'
import {
  gameTeamReadableText,
  isGameTeamInternalSubject
} from '../../../../shared/orchestrator-game-team-readable'
import { GameTeamMentionNamesContext, GameTeamPostText } from './GameTeamPostText'
import { GameTeamAskAnswer } from './GameTeamAskAnswer'

/** Who the lead and each ticket's member are, so a post shows its author's face and name. */
export type GameTeamThreadPeople = {
  lead: TeamScenePortraitSubject | null
  byTicket: ReadonlyMap<string, TeamScenePortraitSubject>
  /** Each ticket's PR as the PRs tab reads it, for a report's or a ready post's card. */
  prByTicket?: ReadonlyMap<string, TeamPrRow>
  /** The person's GitHub avatar for their own posts; null without GitHub sign-in. */
  ownerAvatarUrl?: string | null
}

// Why the mail kinds: the tag reads the same here as in the per-ticket threads.
const TAG_KIND: Partial<Record<GameTeamPostKind, string>> = {
  report: 'worker_done',
  ready: 'merge_ready',
  question: 'question',
  blocked: 'escalation'
}

function authorName(sent: GameTeamAuthor, people: GameTeamThreadPeople): string {
  const author = gameTeamAuthorOf(sent)
  switch (author.kind) {
    case 'lead':
      return (
        people.lead?.name || translate('auto.components.game-inbox.GameTeamThreadView.lead', 'Lead')
      )
    case 'member':
      return people.byTicket.get(author.ticket)?.name || author.ticket
    case 'owner':
      return translate('auto.components.game-inbox.GameTeamThreadView.you', 'You')
    case 'other':
      return author.label
  }
}

function Face({
  author: sent,
  people
}: {
  author: GameTeamAuthor
  people: GameTeamThreadPeople
}): React.JSX.Element {
  const author = gameTeamAuthorOf(sent)
  const who =
    author.kind === 'lead'
      ? people.lead
      : author.kind === 'member'
        ? (people.byTicket.get(author.ticket) ?? null)
        : null
  const Icon = author.kind === 'owner' ? CircleUser : Users
  const icon = (
    <span
      aria-hidden
      className="flex size-7 shrink-0 items-center justify-center rounded-[7px] bg-muted text-muted-foreground"
    >
      <Icon className="size-4" />
    </span>
  )
  if (author.kind === 'owner' && people.ownerAvatarUrl) {
    return <OwnerAvatar url={people.ownerAvatarUrl} fallback={icon} />
  }
  return who ? <TeamCardFace who={who} size={28} fallback={icon} /> : icon
}

/** The person's GitHub face; the plain icon when it cannot load (offline, revoked, moved). */
function OwnerAvatar({
  url,
  fallback
}: {
  url: string
  fallback: React.JSX.Element
}): React.JSX.Element {
  const [failed, setFailed] = React.useState(false)
  if (failed) {
    return fallback
  }
  return (
    <img
      data-team-owner-avatar=""
      src={url}
      alt=""
      aria-hidden
      className="size-7 shrink-0 rounded-[7px] bg-muted object-cover"
      onError={() => setFailed(true)}
    />
  )
}

function failureText(post: GameTeamPost): string | null {
  if (!post.failure) {
    return null
  }
  const label =
    post.failure.kind === 'rejected'
      ? translate('auto.components.game-inbox.GameTeamThreadView.rejected', 'Rejected')
      : translate('auto.components.game-inbox.GameTeamThreadView.failed', 'Failed')
  return post.failure.reason ? `${label}: ${post.failure.reason}` : label
}

/** Work starting and Orca's own notices: one dim line, like a tool call in a chat. */
function QuietPost({
  post,
  people
}: {
  post: GameTeamPost
  people: GameTeamThreadPeople
}): React.JSX.Element {
  const text = post.relayTo
    ? translate(
        'auto.components.game-inbox.GameTeamThreadView.relayed',
        'Passed your message to {{tickets}}',
        { tickets: post.relayTo.join(', ') }
      )
    : post.kind === 'started'
      ? translate(
          'auto.components.game-inbox.GameTeamThreadView.started',
          '{{who}} started {{ticket}}',
          { who: authorName(post.author, people), ticket: post.ticket ?? '' }
        )
      : gameTeamReadableText(post.subject)
  return (
    <div
      data-testid={`game-team-post-${post.id}`}
      data-team-post-kind={post.kind}
      data-team-post-relay={post.relayTo?.join(' ')}
      className="flex min-w-0 items-center gap-2 px-4 py-1 font-mono text-[11px] text-muted-foreground"
    >
      {/* Why wrap a relay: its recipients are the point, a cut list hides who got the words. */}
      <span
        className={cn(
          'min-w-0',
          post.relayTo ? 'break-words' : 'truncate',
          post.failure && 'text-destructive'
        )}
      >
        {text}
      </span>
      <span className="ml-auto shrink-0">{formatUiRelativeTimeFromDate(post.at)}</span>
    </div>
  )
}

/** The person's words a post answers: one line until opened, shown once in the thread (ORCA-1754). */
function OwnerQuote({ words }: { words: string }): React.JSX.Element {
  const [open, setOpen] = React.useState(false)
  return (
    <button
      type="button"
      data-team-post-quote=""
      aria-expanded={open}
      className={cn(
        'block w-full border-l-2 border-border pl-2 text-left text-xs text-muted-foreground hover:text-foreground',
        open ? 'break-words whitespace-pre-wrap' : 'truncate'
      )}
      onClick={() => setOpen(!open)}
    >
      {translate(
        'auto.components.game-inbox.GameTeamThreadView.ownerQuote',
        'You wrote: “{{words}}”',
        {
          words: open ? words : words.replace(/\s+/g, ' ')
        }
      )}
    </button>
  )
}

function Post({
  row,
  people,
  onReply
}: {
  row: GameTeamThreadRow
  people: GameTeamThreadPeople
  onReply: (reply: GameMemberReply) => Promise<void>
}): React.JSX.Element {
  const { post, answered, quote } = row
  if (post.kind === 'started' || post.kind === 'system' || post.relayTo) {
    return <QuietPost post={post} people={people} />
  }
  if (post.kind === 'memory') {
    return (
      <GameTeamMemoryChip
        post={post}
        face={<Face author={post.author} people={people} />}
        name={authorName(post.author, people)}
      />
    )
  }
  const failure = failureText(post)
  const tag = TAG_KIND[post.kind]
  // Why only a report or ready post: that is where upstream's thread shows the PR card.
  const card =
    (post.kind === 'report' || post.kind === 'ready') && post.ticket
      ? people.prByTicket?.get(post.ticket)
      : undefined
  const refs = post.prs.filter((ref) => ref !== card?.url && ref !== card?.label)
  const name = authorName(post.author, people)
  // Why the reply flag: a reply's "Re: …" subject repeats the post it sits under.
  const titled = gameTeamPostSubjectOf(post, answered !== undefined)
  const subject = titled && !isGameTeamInternalSubject(titled) ? titled : null
  const to = (post.to ?? []).map((ticket) => people.byTicket.get(ticket)?.name || ticket)
  return (
    <article
      data-testid={`game-team-post-${post.id}`}
      data-team-post-kind={post.kind}
      data-team-post-reply={row.reply ? '' : undefined}
      className={cn(
        'flex gap-2.5 py-2.5 pr-4',
        // Why indented under a rule: a reply reads as part of the post it answers (ORCA-1754).
        row.reply ? 'ml-[30px] border-l-2 border-border pl-3' : 'pl-4'
      )}
    >
      <Face author={post.author} people={people} />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <span className="shrink-0 text-[13px] font-medium text-foreground">{name}</span>
          {to.length > 0 ? (
            <span data-team-post-to={post.to?.join(' ')} className="min-w-0 truncate">
              {translate('auto.components.game-inbox.GameTeamThreadView.to', 'to {{names}}', {
                names: to.map((one) => `@${one}`).join(', ')
              })}
            </span>
          ) : null}
          {post.ticket && gameTeamAuthorOf(post.author).kind !== 'other' && post.ticket !== name ? (
            <span className="shrink-0 font-mono">{post.ticket}</span>
          ) : null}
          {tag ? <GameInboxKindTag kind={tag} failed={failure !== null} /> : null}
          <span className="ml-auto shrink-0">{formatUiRelativeTimeFromDate(post.at)}</span>
        </div>
        {quote !== null ? <OwnerQuote words={quote} /> : null}
        {subject ? <p className="text-[13px] font-medium break-words">{subject}</p> : null}
        {post.body ? <GameTeamPostText text={post.body} /> : null}
        {card ? <GameTeamPrCard row={card} /> : null}
        {refs.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {refs.map((pr) => (
              <li
                key={pr}
                className="max-w-full truncate rounded-md border border-border px-2 py-0.5 font-mono text-xs text-muted-foreground"
              >
                {pr}
              </li>
            ))}
          </ul>
        ) : null}
        {failure ? (
          <p role="alert" className="text-xs break-words text-destructive">
            {failure}
          </p>
        ) : null}
        {post.waiting && post.author.kind === 'member' ? (
          <GameTeamAskAnswer
            id={post.id}
            ticket={post.author.ticket}
            options={post.options}
            placeholder={translate('teamPanel.inbox.yourAnswer', 'Your answer')}
            onReply={(text) => onReply({ id: post.id, text, ticket: post.ticket ?? undefined })}
          />
        ) : null}
      </div>
    </article>
  )
}

/** The team's mail as one chat, oldest first, following new posts; answer a waiting question in place. */
export function GameTeamThreadView({
  posts,
  people,
  fromThreads,
  onReply
}: {
  posts: readonly GameTeamPost[]
  people: GameTeamThreadPeople
  /** The host is too old to send the whole thread: only the members' side shows. */
  fromThreads: boolean
  onReply: (reply: GameMemberReply) => Promise<void>
}): React.JSX.Element {
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const rows = React.useMemo(() => gameTeamThreadRowsOf(posts), [posts])
  const names = React.useMemo(
    () =>
      // Why tickets too: a member may be named by its ticket as well as its character.
      [...people.byTicket].flatMap(([ticket, one]) => (one.name ? [one.name, ticket] : [ticket])),
    [people.byTicket]
  )
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 72,
    overscan: 8
  })
  const count = rows.length
  // Why: open on the newest post, and follow the thread as the team writes.
  React.useEffect(() => {
    if (count > 0) {
      virtualizer.scrollToIndex(count - 1, { align: 'end' })
    }
  }, [count, virtualizer])
  const hasPosts = count > 0
  // Why: a narrower or wider panel rewraps every post; a thread read at its end stays at its end.
  React.useEffect(() => {
    const node = scrollRef.current
    if (!node || typeof ResizeObserver === 'undefined') {
      return
    }
    let atEnd = true
    let gestureAt = 0
    // Why only after a gesture: the virtualizer moves scrollTop itself as rows re-measure.
    // Why not keys or clicks in a post: typing an answer there is no scroll.
    const onGesture = (event: Event): void => {
      if (event.type !== 'keydown' || event.target === node) {
        gestureAt = Date.now()
      }
    }
    const onScroll = (): void => {
      if (Date.now() - gestureAt < 600) {
        atEnd = node.scrollHeight - node.scrollTop - node.clientHeight < 8
      }
    }
    const observer = new ResizeObserver(() => {
      if (atEnd) {
        node.scrollTop = node.scrollHeight
      }
    })
    node.addEventListener('scroll', onScroll, { passive: true })
    node.addEventListener('wheel', onGesture, { passive: true })
    node.addEventListener('touchmove', onGesture, { passive: true })
    node.addEventListener('keydown', onGesture)
    observer.observe(node)
    // Why the content too: rows re-measure after the width change and grow the thread below the fold.
    if (node.firstElementChild) {
      observer.observe(node.firstElementChild)
    }
    return () => {
      node.removeEventListener('scroll', onScroll)
      node.removeEventListener('wheel', onGesture)
      node.removeEventListener('touchmove', onGesture)
      node.removeEventListener('keydown', onGesture)
      observer.disconnect()
    }
  }, [hasPosts])
  if (count === 0) {
    return (
      <p className="px-4 py-8 text-center text-sm text-muted-foreground">
        {translate(
          'auto.components.game-inbox.GameTeamThreadView.empty',
          'Nobody on the team has written yet.'
        )}
      </p>
    )
  }
  return (
    <GameTeamMentionNamesContext.Provider value={names}>
      <div className="flex min-h-0 flex-1 flex-col">
        {fromThreads ? (
          <p
            role="status"
            className="border-b border-border px-4 py-1.5 text-xs text-muted-foreground"
          >
            {translate(
              'auto.components.game-inbox.GameTeamThreadView.olderHost',
              "This host's Orca shows only the members' mail here; update it to see the whole team."
            )}
          </p>
        ) : null}
        <div
          ref={scrollRef}
          className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto"
          data-testid="game-team-thread"
        >
          <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((item) => {
              const row = rows[item.index]
              return row ? (
                <div
                  key={row.post.id}
                  data-index={item.index}
                  ref={virtualizer.measureElement}
                  className="absolute top-0 left-0 w-full"
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  <Post row={row} people={people} onReply={onReply} />
                </div>
              ) : null
            })}
          </div>
        </div>
      </div>
    </GameTeamMentionNamesContext.Provider>
  )
}

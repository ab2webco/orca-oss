import React from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import {
  gameTeamMentionedTickets,
  gameTeamMentionMatches,
  gameTeamMentionQueryAt,
  type GameTeamMentionable
} from '../../../../shared/orchestrator-game-team-mentions'
import type { GameTeamPostInput } from './game-inbox-threads-client'

function errorText(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : translate('auto.components.game-inbox.GameMemberReplyForm.failed', 'The reply was not sent.')
}

const nameOf = (member: GameTeamMentionable): string => member.name || member.ticket

/** Who a typed message goes to: the one member it names, else the team through the lead. */
export function gameTeamComposerTarget(
  text: string,
  members: readonly GameTeamMentionable[],
  mentions: boolean
): string | null {
  const named = gameTeamMentionedTickets(text, members)
  return mentions && named.length === 1 ? (named[0] ?? null) : null
}

/**
 * The Team thread's composer, like a group chat's (ORCA-1754): it writes to the team (the lead) by
 * default, or to one member named with `@`; typing `@` lists the members.
 */
export function GameTeamComposer({
  members,
  mentions,
  ticket,
  onPost
}: {
  members: readonly GameTeamMentionable[]
  /** The host takes `@name` posts to a member; else they reach the lead, who passes them on. */
  mentions: boolean
  /** The ticket the thread is filtered on, which the post is about. */
  ticket: string | null
  onPost: (post: GameTeamPostInput) => Promise<void>
}): React.JSX.Element {
  const [text, setText] = React.useState('')
  const [caret, setCaret] = React.useState(0)
  const [active, setActive] = React.useState(0)
  const [closed, setClosed] = React.useState(false)
  const [sending, setSending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const field = React.useRef<HTMLTextAreaElement>(null)
  const typed = text.trim()
  const query = closed ? null : gameTeamMentionQueryAt(text, caret)
  const matches = query ? gameTeamMentionMatches(members, query.query) : []
  const to = gameTeamComposerTarget(text, members, mentions)
  const toName = to
    ? nameOf(members.find((one) => one.ticket === to) ?? { ticket: to, name: null })
    : null

  const pick = (member: GameTeamMentionable): void => {
    if (!query) {
      return
    }
    const inserted = `@${nameOf(member)} `
    const next = text.slice(0, query.start) + inserted + text.slice(caret)
    const at = query.start + inserted.length
    setText(next)
    setCaret(at)
    setActive(0)
    requestAnimationFrame(() => {
      const node = field.current
      // Why the value check: keys typed before this frame already moved the caret; a stale one reorders them.
      if (!node || node.value !== next) {
        return
      }
      node.focus()
      node.setSelectionRange(at, at)
    })
  }

  const send = (): void => {
    if (!typed || sending) {
      return
    }
    setSending(true)
    setError(null)
    onPost({ text: typed, ...(ticket ? { ticket } : {}), ...(to ? { to } : {}) })
      .then(() => {
        setText('')
        setCaret(0)
      })
      .catch((cause: unknown) => setError(errorText(cause)))
      .finally(() => setSending(false))
  }

  return (
    <div className="relative space-y-1.5" data-team-composer="">
      {matches.length > 0 ? (
        <ul
          role="listbox"
          aria-label={translate('auto.components.game-inbox.GameTeamComposer.members', 'Members')}
          data-team-composer-mentions=""
          className="absolute right-0 bottom-full left-0 z-10 mb-1 max-h-48 overflow-y-auto rounded-md scrollbar-sleek border border-border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {matches.map((member, index) => (
            <li key={member.ticket} role="option" aria-selected={index === active}>
              <button
                type="button"
                className={cn(
                  'flex w-full min-w-0 items-center gap-2 rounded-sm px-2 py-1 text-left text-xs',
                  index === active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent'
                )}
                // Why mousedown: a click would blur the field and lose the caret first.
                onMouseDown={(event) => {
                  event.preventDefault()
                  pick(member)
                }}
              >
                <span className="truncate font-medium">{nameOf(member)}</span>
                {member.name ? (
                  <span className="ml-auto shrink-0 font-mono text-muted-foreground">
                    {member.ticket}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <p data-team-composer-to={to ?? 'team'} className="truncate text-xs text-muted-foreground">
        {toName
          ? translate(
              'auto.components.game-inbox.GameTeamComposer.toMember',
              'To @{{name}}; the lead sees it too',
              {
                name: toName
              }
            )
          : translate(
              'auto.components.game-inbox.GameTeamComposer.toTeam',
              'To the team: the lead reads it and passes it on'
            )}
      </p>
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          send()
        }}
      >
        <label htmlFor="game-team-composer" className="sr-only">
          {translate(
            'auto.components.game-inbox.GameTeamComposer.label',
            'Your message to the team'
          )}
        </label>
        <Textarea
          id="game-team-composer"
          ref={field}
          rows={1}
          value={text}
          disabled={sending}
          placeholder={translate(
            'auto.components.game-inbox.GameTeamComposer.placeholder',
            'Message the team, or @name a member'
          )}
          className="max-h-32 min-h-8 min-w-0 flex-1 resize-none py-1.5 text-sm [field-sizing:content]"
          onChange={(event) => {
            setText(event.target.value)
            setCaret(event.target.selectionStart ?? event.target.value.length)
            setClosed(false)
            setActive(0)
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) {
              return
            }
            if (matches.length > 0) {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                const step = event.key === 'ArrowDown' ? 1 : -1
                setActive((active + step + matches.length) % matches.length)
                return
              }
              if (event.key === 'Enter' || event.key === 'Tab') {
                event.preventDefault()
                const member = matches[active] ?? matches[0]
                if (member) {
                  pick(member)
                }
                return
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                setClosed(true)
                return
              }
            }
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              send()
            }
          }}
        />
        <Button type="submit" size="sm" disabled={sending || !typed}>
          {translate('auto.components.game-inbox.GameMemberReplyForm.send', 'Send')}
        </Button>
      </form>
      {error ? (
        <p role="alert" className="text-xs break-words text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

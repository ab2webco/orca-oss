import { useState } from 'react'
import { Send } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { CLAUDE_SESSION_OPTION_CATALOG } from '../../../../shared/agent-session-option-catalog-claude-codex'
import type { GameSteerOutcome, GameSteerRequest } from '../../../../shared/orchestrator-game-steer'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'
import { teamSteerOutcomeText } from './team-member-steer-text'
import { teamSteerSubjectOf, useTeamMemberSteer } from './use-team-member-steer'

// Why families, not versions: each host's CLI maps `opus` to its own Opus, as the chat picker does.
const CLAUDE_MODELS = CLAUDE_SESSION_OPTION_CATALOG.models.map(({ id, label }) => ({ id, label }))

type SteerRowCard = Pick<
  TeamMemberCard,
  'paneKey' | 'name' | 'phase' | 'agentType' | 'terminalHandle' | 'host' | 'found'
>

/** The member card's steering row: a message, an interrupt and a model, as `game say|interrupt|model` (ORCA-1672). */
export function TeamMemberSteer({ card }: { card: SteerRowCard }): React.JSX.Element | null {
  // Why keyed: a draft or a result line belongs to one member, never to the next one's Home.
  return <TeamMemberSteerRow key={card.paneKey} card={card} />
}

function TeamMemberSteerRow({ card }: { card: SteerRowCard }): React.JSX.Element | null {
  const { run, pending } = useTeamMemberSteer(card)
  const [text, setText] = useState('')
  const [line, setLine] = useState<{ text: string; failed: boolean } | null>(null)
  const subject = teamSteerSubjectOf(card)
  // Why hidden: only a running member of the lead's Run is steered, as the CLI refuses the rest.
  if (!run || subject.state === 'gone' || !subject.terminalHandle) {
    return null
  }
  const go = async (
    request: GameSteerRequest,
    modelLabel?: string
  ): Promise<GameSteerOutcome | null> => {
    try {
      const outcome = await run(request)
      setLine({ text: teamSteerOutcomeText(outcome, modelLabel), failed: !outcome.done })
      return outcome
    } catch (error) {
      setLine({ text: error instanceof Error ? error.message : String(error), failed: true })
      return null
    }
  }
  const messageLabel = translate('teamPanel.steer.message', 'Message {{name}}', { name: card.name })
  const sendBlocked = subject.state === 'waiting' || subject.state === 'limited'
  return (
    <div data-team-member-steer="" className="flex min-w-0 flex-col gap-1.5">
      <form
        className="flex min-w-0 items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault()
          if (!text.trim() || pending) {
            return
          }
          void go({ verb: 'say', text }).then((outcome) => {
            if (outcome?.done) {
              setText('')
            }
          })
        }}
      >
        <Input
          density="compact"
          data-team-steer-message=""
          className="min-w-0 flex-1"
          value={text}
          placeholder={messageLabel}
          aria-label={messageLabel}
          disabled={sendBlocked}
          onChange={(event) => setText(event.target.value)}
        />
        <Button
          type="submit"
          variant="ghost"
          size="icon-xs"
          data-team-steer-send=""
          aria-label={translate('teamPanel.steer.send', 'Send')}
          disabled={sendBlocked || !text.trim() || pending !== null}
          className="text-muted-foreground hover:text-foreground"
        >
          <Send className="size-3" />
        </Button>
      </form>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="xs"
          data-team-steer-interrupt=""
          disabled={
            (subject.state !== 'working' && subject.state !== 'unknown') || pending !== null
          }
          onClick={() => void go({ verb: 'interrupt' })}
        >
          {translate('teamPanel.steer.interrupt', 'Interrupt')}
        </Button>
        {card.agentType === 'claude' ? (
          <Select
            value=""
            disabled={subject.state !== 'idle' || pending !== null}
            onValueChange={(id) => {
              const label = CLAUDE_MODELS.find((one) => one.id === id)?.label ?? id
              void go({ verb: 'model', model: id, effort: null }, label)
            }}
          >
            <SelectTrigger
              size="xs"
              data-team-steer-model=""
              aria-label={translate('teamPanel.steer.model', 'Switch model')}
              title={
                subject.state === 'idle'
                  ? undefined
                  : translate('teamPanel.steer.modelWhenIdle', 'Switches once its turn ends')
              }
            >
              <SelectValue placeholder={translate('teamPanel.steer.model', 'Switch model')} />
            </SelectTrigger>
            <SelectContent>
              {CLAUDE_MODELS.map((one) => (
                <SelectItem key={one.id} value={one.id}>
                  {one.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </div>
      {line ? (
        <p
          role="status"
          data-team-steer-line=""
          className={
            line.failed
              ? 'break-words text-xs text-destructive'
              : 'break-words text-xs text-muted-foreground'
          }
        >
          {line.text}
        </p>
      ) : null}
    </div>
  )
}

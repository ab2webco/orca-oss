import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { AgentWorkingSpinner } from '@/components/AgentWorkingSpinner'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { useFloatingTerminalKeepOutElement } from '../floating-terminal/floating-terminal-trigger-keep-out'
import { teamDockActionsOf, type TeamAction } from '../../../../shared/team-panel-actions'
import { TeamActionIcon } from './team-action-icons'
import { TeamActionMenu, type TeamLeadMenuItem } from './TeamActionMenu'
import { teamActionHint, teamActionLabel, teamActionOffText } from './team-action-words'

/** The lead pane's live hook status: what ends a run and carries its reply. */
export type TeamLeadTurn = { state: string; stateStartedAt: number; reply: string | null }

export type TeamActionDockProps = {
  actions: TeamAction[]
  memberCount: number
  /** Null when this window cannot see the lead's status; a run then shows no result line. */
  lead: TeamLeadTurn | null
  onRun: (action: TeamAction) => Promise<boolean>
  onOpenLead: () => void
  /** Null when the project has no settings pane (a folder workspace). */
  onNewAction: (() => void) | null
  onEditActions: (() => void) | null
  /**
   * Where the menu goes when the dock sits in a header (the lead's Home): the dock then draws no chips,
   * only a run's confirmation, progress and reply, and the menu holds every action (ORCA-1652).
   */
  menuSlot?: HTMLElement | null
  /** The lead's own entries for the header menu (Resume launches, Name your lead). */
  leadItems?: readonly TeamLeadMenuItem[]
}

// Why 9 s: V30 keeps the result line that long, then the row stands alone again.
const RECEIPT_MS = 9000
// Why 2.6 s: V30's actFlash, two 1.2 s flashes and a beat.
const FRESH_MS = 2600

/** The id of an action that was not in the previous render; never on the first. `key` is the ids joined by newlines. */
function useFreshAction(key: string): string | null {
  const seen = useRef<ReadonlySet<string> | null>(null)
  const [fresh, setFresh] = useState<string | null>(null)
  useEffect(() => {
    const ids = key ? key.split('\n') : []
    const before = seen.current
    seen.current = new Set(ids)
    const added = before ? ids.find((id) => !before.has(id)) : undefined
    if (added) {
      setFresh(added)
    }
  }, [key])
  // Why its own effect: a later id change must not cancel the flash's end.
  useEffect(() => {
    if (!fresh) {
      return
    }
    const timer = setTimeout(() => setFresh(null), FRESH_MS)
    return () => clearTimeout(timer)
  }, [fresh])
  return fresh
}

/** Leading chips that fit on the one line; the rest stay laid out but invisible, for the next measure. */
function useChipsThatFit(): [(node: HTMLDivElement | null) => void, number] {
  // Why state, not a ref: Stop's confirmation unmounts the row, and the observer must follow the new one.
  const [row, setRow] = useState<HTMLDivElement | null>(null)
  const [fit, setFit] = useState(Number.POSITIVE_INFINITY)
  const measure = useCallback((): void => {
    if (!row) {
      return
    }
    const edge = row.getBoundingClientRect().right + 1
    const chips = [...row.children]
    const outside = chips.findIndex((chip) => chip.getBoundingClientRect().right > edge)
    setFit(outside === -1 ? chips.length : Math.max(1, outside))
  }, [row])
  // Why every render: a count, label or language changes chip widths without resizing the row.
  useLayoutEffect(measure)
  useEffect(() => {
    if (!row) {
      return
    }
    // Why flushSync: an observer's update otherwise renders after this frame paints, drawing a chip cut.
    const observer = new ResizeObserver(() => flushSync(measure))
    observer.observe(row)
    return () => observer.disconnect()
  }, [row, measure])
  return [setRow, fit]
}

export function TeamActionDock({
  actions,
  memberCount,
  lead,
  onRun,
  onOpenLead,
  onNewAction,
  onEditActions,
  menuSlot,
  leadItems
}: TeamActionDockProps): React.JSX.Element | null {
  const inHeader = menuSlot !== undefined
  const [confirming, setConfirming] = useState(false)
  const [running, setRunning] = useState<{ action: TeamAction; sentAt: number } | null>(null)
  const [receipt, setReceipt] = useState<{ label: string; text: string } | null>(null)
  const chips = teamDockActionsOf(actions, null)
  const fresh = useFreshAction(actions.map((one) => one.id).join('\n'))
  const [row, fit] = useChipsThatFit()
  // Why both: the menu anchors to a ref object, and the floating button's keep-out follows the mounted element.
  const dock = useRef<HTMLElement>(null)
  const [dockNode, setDockNode] = useState<HTMLElement | null>(null)
  const setDock = useCallback((node: HTMLElement | null) => {
    dock.current = node
    setDockNode(node)
  }, [])
  useFloatingTerminalKeepOutElement(dockNode)
  const stop = actions.find((one) => one.orca === 'stop') ?? null

  // Why stateStartedAt: a state that began after the send is the lead's answer to it.
  // Why during render: React's way to adjust state from a prop, with no stale frame between.
  if (running && lead && lead.state !== 'working' && lead.stateStartedAt > running.sentAt) {
    const text = lead.reply?.split('\n')[0]?.trim() || translate('teamPanel.actions.done', 'Done.')
    setReceipt({ label: teamActionLabel(running.action), text })
    setRunning(null)
  }
  useEffect(() => {
    if (!receipt) {
      return
    }
    const timer = setTimeout(() => setReceipt(null), RECEIPT_MS)
    return () => clearTimeout(timer)
  }, [receipt])

  if (actions.length === 0) {
    return null
  }
  const run = (action: TeamAction): void => {
    const sentAt = Date.now()
    setConfirming(false)
    setReceipt(null)
    if (lead) {
      setRunning({ action, sentAt })
    }
    void onRun(action).then((sent) => {
      if (!sent) {
        setRunning(null)
      }
    })
  }
  const busy = running !== null
  const stopLabel = stop?.off
    ? teamActionOffText(stop.off)
    : translate('teamPanel.actions.stopAll', 'Stop every member')
  return (
    <section
      ref={setDock}
      data-team-action-dock=""
      aria-label={translate('teamPanel.actions.label', 'Actions')}
      className={
        inHeader
          ? 'relative flex flex-none flex-col gap-1.5 px-3 pb-2 empty:hidden'
          : 'relative flex flex-none flex-col gap-1.5 border-t border-border bg-sidebar px-2.5 py-2'
      }
    >
      {confirming && stop ? (
        <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
          <span className="min-w-0 flex-[1_1_140px]">
            {translate(
              'teamPanel.actions.stopConfirm',
              'Stop all {{count}} members? They stay stopped until you push them.',
              { count: memberCount }
            )}
          </span>
          <Button variant="destructive" size="sm" className="h-7" onClick={() => run(stop)}>
            {teamActionLabel(stop)}
          </Button>
          <Button variant="ghost" size="sm" className="h-7" onClick={() => setConfirming(false)}>
            {translate('teamPanel.actions.cancel', 'Cancel')}
          </Button>
        </div>
      ) : (
        <>
          {receipt ? (
            <div
              role="status"
              aria-live="polite"
              className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"
            >
              <span aria-hidden className="text-status-success">
                ✓
              </span>
              <span className="min-w-0 flex-1 truncate">{`${receipt.label}: ${receipt.text}`}</span>
              <button
                type="button"
                className="flex-none underline underline-offset-2 hover:text-foreground"
                onClick={onOpenLead}
              >
                {translate('teamPanel.actions.seeReply', 'See reply')}
              </button>
            </div>
          ) : null}
          {inHeader && running && !receipt ? (
            <div
              role="status"
              aria-live="polite"
              data-team-action-running={running.action.id}
              className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"
            >
              <AgentWorkingSpinner className="size-[9px] flex-none" />
              <span className="min-w-0 flex-1 truncate">
                {translate('teamPanel.actions.running', 'Running {{action}}…', {
                  action: teamActionLabel(running.action)
                })}
              </span>
            </div>
          ) : null}
          {inHeader ? (
            menuSlot ? (
              createPortal(
                <TeamActionMenu
                  actions={actions}
                  leadItems={leadItems}
                  disabled={busy}
                  side="bottom"
                  onRun={run}
                  onStop={() => setConfirming(true)}
                  onNewAction={onNewAction}
                  onEditActions={onEditActions}
                />,
                menuSlot
              )
            ) : null
          ) : (
            <div className="flex min-w-0 items-center gap-1">
              <div ref={row} className="flex min-w-0 flex-1 gap-1 overflow-hidden">
                {chips.map((action, at) => {
                  const now = action.now !== null
                  const own = running?.action.id === action.id
                  const hidden = at >= fit
                  return (
                    <button
                      key={action.id}
                      type="button"
                      data-team-action={action.id}
                      data-team-action-fresh={action.id === fresh ? '' : undefined}
                      title={action.off ? teamActionOffText(action.off) : teamActionHint(action)}
                      aria-label={
                        now && !own
                          ? `${teamActionLabel(action)}, ${teamActionHint(action)}`
                          : undefined
                      }
                      disabled={(busy && !own) || action.off !== null}
                      aria-hidden={hidden || undefined}
                      tabIndex={hidden ? -1 : undefined}
                      onClick={() => (own ? undefined : run(action))}
                      className={cn(
                        'inline-flex h-7 flex-none items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-45 disabled:hover:bg-transparent',
                        now && 'bg-muted text-foreground hover:bg-accent',
                        action.id === fresh &&
                          'motion-safe:animate-[team-action-fresh_1.2s_ease-out_2]',
                        hidden && 'invisible'
                      )}
                    >
                      {own ? (
                        <AgentWorkingSpinner className="mx-0.5 size-[9px]" />
                      ) : (
                        <TeamActionIcon
                          icon={action.icon}
                          className={now ? 'text-muted-foreground' : 'text-muted-foreground/70'}
                        />
                      )}
                      <span>{teamActionLabel(action)}</span>
                      {now && !own ? (
                        <b className="text-[11px] font-medium tabular-nums text-muted-foreground">
                          {action.now?.count}
                        </b>
                      ) : null}
                    </button>
                  )
                })}
              </div>
              {stop ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="size-7 text-muted-foreground hover:text-status-attention"
                      aria-label={stopLabel}
                      disabled={stop.off !== null || busy}
                      onClick={() => setConfirming(true)}
                    >
                      <TeamActionIcon icon="stop" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top" sideOffset={4}>
                    {stopLabel}
                  </TooltipContent>
                </Tooltip>
              ) : null}
              <TeamActionMenu
                actions={actions}
                disabled={busy}
                anchor={dock}
                onRun={run}
                onStop={() => setConfirming(true)}
                onNewAction={onNewAction}
                onEditActions={onEditActions}
              />
            </div>
          )}
        </>
      )}
    </section>
  )
}

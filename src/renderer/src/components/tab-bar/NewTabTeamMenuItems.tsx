import React, { useEffect, useState } from 'react'
import { Archive, Crown, Plus, RotateCcw, UserPlus } from 'lucide-react'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@/components/ui/dropdown-menu'
import { translate } from '@/i18n/i18n'
import type { TeamTodoTicket } from '../../../../shared/team-panel-model-types'
import type { AgentRowAccount } from './new-tab-agent-row-account'
import { NewTabAgentAccountSubmenu } from './NewTabAgentAccountSubmenu'
import { keepSubmenuOpenOnParentMenuFocus } from './new-tab-submenu-fit'
import { useSubmenuOffsetsInWindow } from './use-submenu-offsets-in-window'
import type { NewTabTeamMenuState } from './new-tab-team-menu-state'

type Provider = 'claude' | 'codex'

export type NewTabTeamMenuItemsProps = {
  state: Extract<NewTabTeamMenuState, { kind: 'lead-live' | 'lead-closed' }>
  /** The member agent's accounts while a lead is live; Claude's for a fresh lead. */
  account: AgentRowAccount
  labelOf: (provider: Provider, accountId: string | null) => string
  onGoToLead: () => void
  onAddMember: (ticket: TeamTodoTicket, accountId: string | null) => void
  onReopen: () => void
  /** Discards the saved lead instead of reopening it (ORCA-1479). */
  onRetire: () => void
  onStartFresh: (accountId: string | null) => void
}

const ROW = 'gap-2 rounded-[7px] px-2 py-1.5 text-[12px] leading-5 font-medium'
const ICON = 'size-4 shrink-0 text-muted-foreground'
// Why: the Add member submenu's w-72, the width it needs beside the + menu.
const ADD_MEMBER_WIDTH_PX = 288
const LABEL = 'px-2 pt-1.5 pb-1 text-[11px] font-medium text-muted-foreground'

// Why: the name part of an email reads as the account; the whole one waits in the submenu.
function shortAccount(label: string): string {
  const at = label.indexOf('@')
  return at > 0 ? label.slice(0, at) : label
}

/** The + menu's Team group: the project's live or kept lead, never a second team (ORCA-717). */
export function NewTabTeamMenuItems(props: NewTabTeamMenuItemsProps): React.JSX.Element {
  const { state, account } = props
  const [picked, setPicked] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<'fresh' | 'retire' | null>(null)
  const addMemberFit = useSubmenuOffsetsInWindow(ADD_MEMBER_WIDTH_PX, 0)
  // Why: a pick in the lead's account list unmounts the row that held focus; the confirm takes it.
  useEffect(() => {
    if (confirming) {
      document.querySelector<HTMLElement>(`[data-new-tab-team-confirm="${confirming}"]`)?.focus()
    }
  }, [confirming])
  const accountId = account.kind === 'picker' ? (picked ?? account.checkedId) : null
  // Why: a lead named after its role would read "Go to lead · Lead"; the role already says it.
  const leadName = state.kind === 'lead-live' ? state.leadName : null
  const leadLabel = leadName && !/^lead$/i.test(leadName.trim()) ? leadName : null

  const accountBeside = (ariaLabel: string): React.JSX.Element | null => {
    if (account.kind === 'picker') {
      return (
        <NewTabAgentAccountSubmenu
          provider={account.provider}
          ariaLabel={ariaLabel}
          triggerLabel={props.labelOf(account.provider, accountId)}
          rows={account.rows}
          checkedId={accountId}
          labelOf={(row) => props.labelOf(account.provider, row.id)}
          onPick={setPicked}
          keepOpen
        />
      )
    }
    if (account.kind === 'own-login' || account.kind === 'host-login') {
      return (
        <span className="shrink-0 px-1.5 text-[11px] text-muted-foreground">
          {account.kind === 'own-login'
            ? translate('newTabMenu.account.ownLogin', 'Own login')
            : translate('newTabMenu.account.hostLogin', 'Host login')}
        </span>
      )
    }
    return null
  }
  const memberAccount =
    state.kind === 'lead-live'
      ? accountBeside(translate('newTabMenu.team.chooseMember', "Choose the member's account"))
      : null
  const startFreshText = (
    <>
      <Plus aria-hidden className={ICON} />
      <span className="truncate">
        {translate('newTabMenu.team.startFresh', 'Start a new lead…')}
      </span>
    </>
  )

  return (
    <>
      <DropdownMenuLabel className={LABEL}>
        {translate('newTabMenu.team.group', 'Team')}
      </DropdownMenuLabel>
      {state.kind === 'lead-live' ? (
        <>
          <DropdownMenuItem className={ROW} onSelect={props.onGoToLead}>
            <Crown aria-hidden className={ICON} />
            <span className="truncate">
              {translate('newTabMenu.team.goToLeadUnnamed', 'Go to lead')}
              {leadLabel && <span className="text-muted-foreground"> · {leadLabel}</span>}
            </span>
          </DropdownMenuItem>
          <DropdownMenuSub onOpenChange={addMemberFit.onOpenChange}>
            <DropdownMenuSubTrigger ref={addMemberFit.triggerRef} className={ROW}>
              <UserPlus aria-hidden className={ICON} />
              <span className="truncate">
                {translate('newTabMenu.team.addMember', 'Add member…')}
              </span>
            </DropdownMenuSubTrigger>
            {/* Why the account inside: beside the row its chevron doubled the row's and cut the label. */}
            <DropdownMenuSubContent
              className="w-72"
              {...addMemberFit.offsets}
              onFocusOutside={keepSubmenuOpenOnParentMenuFocus}
            >
              {memberAccount ? (
                <>
                  <div className="flex items-center">
                    <span className={`min-w-0 flex-1 truncate ${LABEL}`}>
                      {translate('newTabMenu.team.memberAccount', 'Member account')}
                    </span>
                    {memberAccount}
                  </div>
                  <DropdownMenuSeparator />
                </>
              ) : null}
              {state.todo.length === 0 ? (
                <DropdownMenuItem disabled className={ROW}>
                  {translate('newTabMenu.team.todoEmpty', 'To Do is empty')}
                </DropdownMenuItem>
              ) : (
                state.todo.map((ticket) => (
                  <DropdownMenuItem
                    key={ticket.identifier}
                    className={ROW}
                    onSelect={() => props.onAddMember(ticket, accountId)}
                  >
                    <span className="shrink-0">{ticket.identifier}</span>
                    <span className="truncate font-normal text-muted-foreground">
                      {ticket.title}
                    </span>
                  </DropdownMenuItem>
                ))
              )}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </>
      ) : (
        <>
          <DropdownMenuItem
            className={ROW}
            onSelect={props.onReopen}
            // Why a hover hint: the kept lead's account is not a choice here, so no line of its own.
            title={translate('newTabMenu.team.reopenOn', 'Reopens on {{value}}', {
              value: props.labelOf('claude', state.accountId)
            })}
          >
            <RotateCcw aria-hidden className={ICON} />
            <span className="truncate">{translate('newTabMenu.team.reopen', 'Reopen team')}</span>
          </DropdownMenuItem>
          {confirming ? (
            <>
              <DropdownMenuLabel className={LABEL}>
                {confirming === 'retire'
                  ? translate(
                      'newTabMenu.team.retireConfirm',
                      'Retire the saved lead? Orca forgets its conversation.'
                    )
                  : translate('newTabMenu.team.startFreshConfirm', 'Start a new lead?')}
              </DropdownMenuLabel>
              <div className="flex items-center gap-1">
                <DropdownMenuItem
                  data-new-tab-team-confirm={confirming}
                  className={`min-w-0 flex-1 ${ROW}`}
                  onSelect={() =>
                    confirming === 'retire' ? props.onRetire() : props.onStartFresh(accountId)
                  }
                >
                  <span className="shrink-0">
                    {confirming === 'retire'
                      ? translate('newTabMenu.team.retire', 'Retire')
                      : translate('newTabMenu.team.start', 'Start')}
                  </span>
                  {/* Why here: the account a new lead runs on matters at the moment it starts. */}
                  {confirming === 'fresh' && accountId ? (
                    <span className="truncate font-normal text-muted-foreground">
                      {shortAccount(props.labelOf('claude', accountId))}
                    </span>
                  ) : null}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className={`flex-1 ${ROW} text-muted-foreground`}
                  onSelect={(event) => {
                    event.preventDefault()
                    setConfirming(null)
                  }}
                >
                  {translate('newTabMenu.team.cancel', 'Cancel')}
                </DropdownMenuItem>
              </div>
            </>
          ) : (
            <>
              {account.kind === 'picker' ? (
                // Why a submenu: the account is picked inside it, never shown as a line in the menu.
                <NewTabAgentAccountSubmenu
                  provider={account.provider}
                  trigger="row"
                  heading={translate('newTabMenu.team.chooseLead', "Choose the lead's account")}
                  triggerLabel={props.labelOf(account.provider, accountId)}
                  rows={account.rows}
                  checkedId={accountId}
                  labelOf={(row) => props.labelOf(account.provider, row.id)}
                  onPick={(id) => {
                    setPicked(id)
                    setConfirming('fresh')
                  }}
                  keepOpen
                >
                  {startFreshText}
                </NewTabAgentAccountSubmenu>
              ) : (
                <DropdownMenuItem
                  className={ROW}
                  onSelect={(event) => {
                    // Why in the menu: starting fresh retires the kept lead, so it asks first, no dialog.
                    event.preventDefault()
                    setConfirming('fresh')
                  }}
                >
                  {startFreshText}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                data-new-tab-team-retire=""
                className={ROW}
                onSelect={(event) => {
                  // Why asks first: retiring discards the conversation Reopen team would resume.
                  event.preventDefault()
                  setConfirming('retire')
                }}
              >
                <Archive aria-hidden className={ICON} />
                <span className="truncate">
                  {translate('newTabMenu.team.retireKept', 'Retire saved lead…')}
                </span>
              </DropdownMenuItem>
            </>
          )}
        </>
      )}
    </>
  )
}

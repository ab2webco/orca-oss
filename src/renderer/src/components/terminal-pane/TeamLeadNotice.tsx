import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Crown, Loader2, RotateCcw, X } from 'lucide-react'
import { useAppStore } from '@/store'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import { useNewTabTeamMenu } from '../tab-bar/use-new-tab-team-menu'
import { useNewTabTeamActions } from '../tab-bar/use-new-tab-team-actions'
import { stripLeadingAgentTitleDecoration } from '../../../../shared/agent-title-decoration'
import type { TeamSessionRef } from '../../../../shared/team-panel-model-types'
import { isPaneOfTab, isPlainClaudeTab, teamLeadNoticeOf } from './team-lead-notice-state'
import { dismissTeamLeadNotice, useTeamLeadNoticeDismissed } from './team-lead-notice-dismissals'

type TeamLeadNoticeProps = { tabId: string; worktreeId: string; isWorktreeActive: boolean }

/**
 * Over a plain Claude tab in a project that has a team: go to its lead or reopen it (ORCA-717).
 * Why only in the active worktree: the lead reads ask the active workspace's host.
 */
export function TeamLeadNotice({
  tabId,
  worktreeId,
  isWorktreeActive
}: TeamLeadNoticeProps): React.JSX.Element | null {
  // Why one boolean: every terminal tab mounts this, and a stable value skips re-renders.
  const plainClaude = useAppStore((s) => {
    if (!isWorktreeActive) {
      return false
    }
    const tab = s.tabsByWorktree[worktreeId]?.find((one) => one.id === tabId)
    const entries = Object.values(s.agentStatusByPaneKey).filter((entry) =>
      isPaneOfTab(entry.paneKey, tabId)
    )
    return isPlainClaudeTab(tab, entries)
  })
  const projectKey = useAppStore((s) => s.getKnownWorktreeById(worktreeId)?.repoId ?? null)
  const dismissed = useTeamLeadNoticeDismissed(projectKey)
  // Why mounted only then: the lead reads run once per Claude session start, not per tab.
  return plainClaude && projectKey && !dismissed ? (
    <PlainClaudeTeamLeadNotice tabId={tabId} worktreeId={worktreeId} projectKey={projectKey} />
  ) : null
}

const NO_FOCUS = (): void => {}

function useLeadPlace(lead: TeamSessionRef | null): { tab: string; worktree: string } | null {
  const tab = useAppStore((s) => {
    const found = lead?.worktreeId
      ? s.tabsByWorktree[lead.worktreeId]?.find((one) => isPaneOfTab(lead.paneKey, one.id))
      : undefined
    return found ? (found.customTitle ?? stripLeadingAgentTitleDecoration(found.title)) : null
  })
  const worktree = useAppStore((s) =>
    lead?.worktreeId ? (s.getKnownWorktreeById(lead.worktreeId)?.displayName ?? null) : null
  )
  return tab && worktree ? { tab, worktree } : null
}

function PlainClaudeTeamLeadNotice({
  tabId,
  worktreeId,
  projectKey
}: {
  tabId: string
  worktreeId: string
  projectKey: string
}): React.JSX.Element | null {
  // Why: the terminal tab is memoized; without this a language switch waits for the next read.
  useTranslation()
  const menu = useNewTabTeamMenu(worktreeId)
  const actions = useNewTabTeamActions({
    worktreeId,
    groupId: '',
    menu,
    onFocusTerminal: NO_FOCUS
  })
  const [reopening, setReopening] = useState(false)
  const notice = teamLeadNoticeOf(tabId, menu.state)
  const place = useLeadPlace(notice?.kind === 'go-to-lead' ? notice.lead : null)
  if (!notice) {
    return null
  }
  const dismiss = (): void => dismissTeamLeadNotice(projectKey)
  const project = menu.projectName
  const title = project
    ? translate('teamPanel.leadNotice.title', '{{project}} has a team.', { project })
    : translate('teamPanel.leadNotice.titleUnnamed', 'This project has a team.')
  const detail =
    notice.kind === 'reopen'
      ? translate(
          'teamPanel.leadNotice.closed',
          'Its lead is closed, and Orca kept its conversation.'
        )
      : place
        ? translate(
            'teamPanel.leadNotice.liveIn',
            'Its lead is in tab “{{tab}}” of {{worktree}}.',
            place
          )
        : translate('teamPanel.leadNotice.live', 'Its lead is live in another pane.')
  // Why grow and a wrapping label: alone on its row the button fills it, and a narrow center wraps its label whole, never cut.
  const action = 'min-w-0 max-w-full grow h-auto min-h-6 whitespace-normal'
  return (
    <div
      data-team-lead-notice={notice.kind}
      role="status"
      className="min-w-0 shrink-0 overflow-hidden border-b border-border bg-card text-xs text-muted-foreground"
    >
      {/* Why the dismiss apart: it stays in the corner while the text and action wrap. */}
      <div className="flex min-h-8 items-start gap-1 py-1 pr-1 pl-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 py-0.5">
          <span className="flex min-w-0 flex-[999_1_12rem] items-center gap-1.5">
            <Crown className="size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0">
              <span className="font-medium text-foreground">{title}</span> {detail}
            </span>
          </span>
          {notice.kind === 'go-to-lead' ? (
            <Button size="xs" variant="outline" className={action} onClick={actions.onGoToLead}>
              <Crown aria-hidden />
              <span data-team-lead-notice-label>
                {translate('newTabMenu.team.goToLeadUnnamed', 'Go to lead')}
              </span>
            </Button>
          ) : (
            <Button
              size="xs"
              variant="outline"
              className={action}
              disabled={reopening}
              onClick={() => {
                setReopening(true)
                void actions.onReopen().then((reopened) => {
                  setReopening(false)
                  // Why: the team it named is now live elsewhere, so this notice is out of date.
                  if (reopened) {
                    dismiss()
                  }
                })
              }}
            >
              {/* Why the icon only: a label swap would resize the button mid-action. */}
              {reopening ? (
                <Loader2 className="animate-spin" aria-hidden />
              ) : (
                <RotateCcw aria-hidden />
              )}
              <span data-team-lead-notice-label>
                {translate('newTabMenu.team.reopen', 'Reopen team')}
              </span>
            </Button>
          )}
        </div>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={translate('teamPanel.leadNotice.dismiss', 'Dismiss')}
          onClick={dismiss}
        >
          <X aria-hidden />
        </Button>
      </div>
    </div>
  )
}

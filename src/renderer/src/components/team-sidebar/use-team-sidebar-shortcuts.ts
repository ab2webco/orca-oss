import { useEffect } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { isEditableTarget } from '@/lib/editable-target'
import { getShortcutPlatform } from '@/lib/shortcut-platform'
import { useSidebarTeamRosterStore } from '@/components/sidebar/sidebar-team-roster'
import { keybindingMatchesAction, type KeybindingActionId } from '../../../../shared/keybindings'
import { nextMemberNeedingYou, teamMemberSelectionOf } from './team-sidebar-model'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { openLeadInbox } from './team-sidebar-lead-home'
import { focusFirstLeadQuestion } from './team-inbox-question-focus'
import { useTeamSidebarStore, type TeamSidebarView } from './team-sidebar-store'
import { goToLeadTarget } from './team-sidebar-go-to-lead'
import { teamSidebarLeadSelectionOf, teamSidebarLeadStatus } from './team-sidebar-leads'
import { useTeamSidebarLeadRowsStore } from './use-team-sidebar-leads'

function showView(view: TeamSidebarView): void {
  const app = useAppStore.getState()
  app.setSidebarOpen(true)
  useTeamSidebarStore.getState().setView(view)
  if (app.activeView !== 'terminal') {
    app.setActiveView('terminal')
  }
}

function sayNothingNeedsYou(): void {
  toast(translate('teamSidebar.shortcut.noQuestion', 'Nothing needs you right now'))
}

const RUN: Partial<Record<KeybindingActionId, () => void>> = {
  'team.showTeam': () => showView('team'),
  'team.showWorkspaces': () => showView('workspaces'),
  'team.goToLead': () => {
    const rows = useTeamSidebarLeadRowsStore.getState().rows
    const selection = useTeamSidebarStore.getState().selection
    const openLead = useSidebarTeamRosterStore.getState().model?.lead ?? null
    const panes = useAppStore.getState().agentStatusByPaneKey
    const target = goToLeadTarget(
      rows,
      selection?.kind === 'lead' ? selection.paneKey : null,
      (row) =>
        teamSidebarLeadStatus(
          row,
          row.paneKey ? (panes.get(row.paneKey)?.state ?? null) : null,
          row.current ? (openLead?.status ?? null) : null
        ) === 'attention'
    )
    if (target) {
      showView('team')
      selectTeamSidebarRow(teamSidebarLeadSelectionOf(target))
    } else if (openLead) {
      // Why: a closed sidebar never drew the Leads list, but the open project's lead is known.
      showView('team')
      selectTeamSidebarRow({
        kind: 'lead',
        paneKey: openLead.paneKey,
        worktreeId: openLead.worktreeId
      })
    } else {
      toast(translate('teamSidebar.shortcut.noLead', 'No lead is running'))
    }
  },
  'team.answerNeedsYou': () => {
    // Why Bandeja: it is the questions' one home, where the first question's first option waits.
    const lead = useSidebarTeamRosterStore.getState().model?.lead
    if (!lead) {
      sayNothingNeedsYou()
      return
    }
    showView('team')
    openLeadInbox({ paneKey: lead.paneKey, worktreeId: lead.worktreeId }, 'pending')
    if (lead.worktreeId) {
      focusFirstLeadQuestion(lead.worktreeId, sayNothingNeedsYou)
    } else {
      // Why: Bandeja reads questions from the lead's worktree; a lead with none yet has none to read.
      sayNothingNeedsYou()
    }
  },
  'team.nextNeedsYou': () => {
    showView('team')
    const members = useSidebarTeamRosterStore.getState().model?.members ?? []
    const selection = useTeamSidebarStore.getState().selection
    const paneKey = nextMemberNeedingYou(
      members,
      selection?.kind === 'member' ? selection.paneKey : null
    )
    const card = members.find((one) => one.paneKey === paneKey)
    if (card) {
      selectTeamSidebarRow(teamMemberSelectionOf(card))
    } else {
      toast(translate('teamSidebar.shortcut.noMember', 'No member needs you right now'))
    }
  }
}

const ACTIONS = Object.keys(RUN) as KeybindingActionId[]

/** The rail's and the team's keyboard shortcuts, listed in Settings > Shortcuts (ORCA-1652). */
export function useTeamSidebarShortcuts(): void {
  const keybindings = useAppStore((s) => s.keybindings)
  const activeModal = useAppStore((s) => s.activeModal)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (activeModal !== 'none' || event.repeat || isEditableTarget(event.target)) {
        return
      }
      const platform = getShortcutPlatform()
      const action = ACTIONS.find((id) => keybindingMatchesAction(id, event, platform, keybindings))
      if (action) {
        event.preventDefault()
        RUN[action]?.()
      }
    }
    window.addEventListener('keydown', onKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [activeModal, keybindings])
}

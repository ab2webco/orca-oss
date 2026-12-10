import { useEffect } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { isEditableTarget } from '@/lib/editable-target'
import { getShortcutPlatform } from '@/lib/shortcut-platform'
import { useSidebarTeamRosterStore } from '@/components/sidebar/sidebar-team-roster'
import { keybindingMatchesAction, type KeybindingActionId } from '../../../../shared/keybindings'
import { nextMemberNeedingYou } from './team-sidebar-model'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { useTeamSidebarStore, type TeamSidebarView } from './team-sidebar-store'

function showView(view: TeamSidebarView): void {
  const app = useAppStore.getState()
  app.setSidebarOpen(true)
  useTeamSidebarStore.getState().setView(view)
  if (app.activeView !== 'terminal') {
    app.setActiveView('terminal')
  }
}

const RUN: Partial<Record<KeybindingActionId, () => void>> = {
  'team.showTeam': () => showView('team'),
  'team.showWorkspaces': () => showView('workspaces'),
  'team.goToLead': () => {
    showView('team')
    const lead = useSidebarTeamRosterStore.getState().model?.lead
    if (lead) {
      selectTeamSidebarRow({ kind: 'lead', paneKey: lead.paneKey, worktreeId: lead.worktreeId })
    }
  },
  'team.answerNeedsYou': () => {
    showView('team')
    // Why a frame: the Team view mounts on this same key press when Workspaces was showing.
    requestAnimationFrame(() => {
      const first = document.querySelector<HTMLElement>(
        '[data-team-sidebar-section="needs-you"] button'
      )
      if (first) {
        first.focus()
      } else {
        toast(translate('teamSidebar.shortcut.noQuestion', 'Nothing needs you right now'))
      }
    })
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
      selectTeamSidebarRow({ kind: 'member', paneKey: card.paneKey, worktreeId: card.worktreeId })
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

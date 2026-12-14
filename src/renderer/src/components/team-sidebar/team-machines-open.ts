import { useAppStore } from '@/store'
import { useTeamSidebarStore } from './team-sidebar-store'

const MAX_FRAMES = 30

/** Opens the Machines rail page, scrolled to one machine's card when given (ORCA-1652). */
export function openTeamMachines(machineKey: string | null = null): void {
  const state = useAppStore.getState()
  useTeamSidebarStore.getState().setView('machines')
  state.setSidebarOpen(true)
  if (state.activeView !== 'terminal') {
    state.setActiveView('terminal')
  }
  if (!machineKey) {
    return
  }
  // Why frames: the page mounts after the view switch, and its cards after the model reads.
  let frames = 0
  const reveal = (): void => {
    const card = document.querySelector<HTMLElement>(
      `[data-team-machines-page] [data-team-machine-key="${CSS.escape(machineKey)}"]`
    )
    if (card) {
      card.scrollIntoView({ block: 'nearest' })
      card.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
      return
    }
    if (++frames < MAX_FRAMES) {
      requestAnimationFrame(reveal)
    }
  }
  requestAnimationFrame(reveal)
}

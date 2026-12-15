export const AGENTS_INSTALLED_SECTION_ID = 'agents-installed'

const AVAILABLE_CHOICE = '[role="radiogroup"] [role="radio"]:not([aria-disabled="true"])'

/**
 * The Chat or CLI choice "Choose per agent" lands on: the first Installed row that has one,
 * preferring its current choice.
 */
export function findInstalledAgentChoice(list: HTMLElement): HTMLElement | null {
  for (const row of list.querySelectorAll<HTMLElement>('[data-agent-opens-as]')) {
    const choice =
      row.querySelector<HTMLElement>(`${AVAILABLE_CHOICE}[aria-checked="true"]`) ??
      row.querySelector<HTMLElement>(AVAILABLE_CHOICE)
    if (choice) {
      return choice
    }
  }
  return null
}

/** "Choose per agent": scrolls to the Installed list and focuses a Chat or CLI choice. */
export function revealInstalledAgentChoice(): void {
  const list = document.getElementById(AGENTS_INSTALLED_SECTION_ID)
  if (!list) {
    return
  }
  const choice = findInstalledAgentChoice(list)
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  // The choice, not its row: an open row can be taller than the view and push the heading off.
  ;(choice ?? list).scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
  ;(choice ?? list).focus({ preventScroll: true })
}

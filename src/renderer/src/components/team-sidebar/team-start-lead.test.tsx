// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  NewTabAccountChoice,
  NewTabAccountRow
} from '../../../../shared/new-tab-account-choice'
import { rememberLeadAccount, rememberedLeadAccountOf } from './team-lead-account-memory'
import { TeamStartLeadButton } from './team-start-lead'

const STATE = {
  activeWorktreeId: 'wt-1',
  getKnownWorktreeById: (id: string) => (id === 'wt-1' ? { repoId: 'repo-1' } : undefined)
}
vi.mock('@/store', () => ({
  useAppStore: (select: (state: typeof STATE) => unknown) => select(STATE)
}))

let choice: NewTabAccountChoice | null = null
vi.mock('@/components/tab-bar/use-new-tab-agent-accounts', () => ({
  useNewTabAgentAccounts: () => ({
    local: true,
    providers: { claude: choice ? { choice, resolvedId: null } : null, codex: null },
    labelOf: (_provider: string, id: string | null) => id ?? 'System login'
  })
}))

const row = (id: string, over: Partial<NewTabAccountRow> = {}): NewTabAccountRow => ({
  id,
  email: `${id}@example.test`,
  disabled: null,
  inUseBy: [],
  otherModel: false,
  usedPercent: 20,
  sessionPercent: 10,
  weeklyPercent: 20,
  ...over
})

beforeEach(() => window.localStorage.clear())
afterEach(() => {
  cleanup()
  choice = null
})

describe('TeamStartLeadButton', () => {
  it('starts at once on the only account, names it, and keeps it for the project', () => {
    choice = { kind: 'picker', defaultId: 'acct-a', rows: [row('acct-a')] }
    const onStart = vi.fn()
    render(<TeamStartLeadButton onStart={onStart} />)

    expect(screen.getByText('acct-a')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Start lead' }))

    expect(onStart).toHaveBeenCalledWith('acct-a')
    expect(rememberedLeadAccountOf('repo-1')).toBe('acct-a')
  })

  it('says why the only account cannot start, and does not start', () => {
    choice = { kind: 'picker', defaultId: null, rows: [row('acct-a', { disabled: 'limited' })] }
    const onStart = vi.fn()
    render(<TeamStartLeadButton onStart={onStart} />)

    const start = screen.getByRole('button', { name: 'Start lead' })
    expect((start as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('acct-a · Limit reached')).toBeTruthy()
  })

  it("with several accounts lists each one's 5h and 7d use, the project's last first, and Enter starts it", async () => {
    choice = {
      kind: 'picker',
      defaultId: 'acct-a',
      rows: [row('acct-a'), row('acct-b', { sessionPercent: 55, weeklyPercent: 81 }), row('acct-c')]
    }
    rememberLeadAccount('repo-1', 'acct-b')
    const onStart = vi.fn()
    render(<TeamStartLeadButton onStart={onStart} />)

    // Why the pointer: a keyboard open focuses the first row by itself; a click leaves it to us.
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Start lead' }), {
      button: 0,
      ctrlKey: false,
      pointerType: 'mouse'
    })
    const items = await screen.findAllByRole('menuitem')
    expect(items.map((one) => one.getAttribute('data-team-start-lead-account'))).toEqual([
      'acct-b',
      'acct-a',
      'acct-c'
    ])
    expect(items[0].textContent).toContain('5h 55% · 7d 81%')
    await act(() => new Promise((resolve) => requestAnimationFrame(resolve)))
    expect(document.activeElement).toBe(items[0])

    fireEvent.keyDown(items[0], { key: 'Enter' })
    expect(onStart).toHaveBeenCalledWith('acct-b')
  })
})

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

// Why: lucide's circular ESM re-exports do not load under Vite's runner; icons are not under test.
vi.mock('lucide-react-native', async () => {
  const { createElement: h } = await import('react')
  const Icon = () => h('span')
  return new Proxy(
    {},
    {
      get: (_target, name) => (typeof name === 'string' && name !== 'then' ? Icon : undefined),
      has: (_target, name) => typeof name === 'string' && name !== 'then'
    }
  )
})

// Why: the sheet's drawer animates natively; its actions are what is under test.
vi.mock('../components/ActionSheetModal', async () => {
  const { createElement: h } = await import('react')
  return {
    ActionSheetModal: ({
      visible,
      actions
    }: {
      visible: boolean
      actions: { label: string; onPress: () => void }[]
    }) =>
      visible
        ? h(
            'div',
            { role: 'menu' },
            actions.map((one) => h('button', { key: one.label, onClick: one.onPress }, one.label))
          )
        : null
  }
})

import { HostTeamActions } from './HostTeamActions'

function mount(onAddMember: (() => void) | null) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const calls = {
    onStartFreshLead: vi.fn(),
    onNewWorkspace: vi.fn(),
    onOpenPlugins: vi.fn(),
    onOpenTasks: vi.fn(),
    onOpenAccounts: vi.fn()
  }
  act(() => root.render(<HostTeamActions connected onAddMember={onAddMember} {...calls} />))
  const press = (label: string) =>
    act(() =>
      [...container.querySelectorAll<HTMLElement>('[role="button"], button')]
        .find((one) => (one.getAttribute('aria-label') ?? one.textContent) === label)!
        .click()
    )
  const menu = () =>
    [...container.querySelectorAll('[role="menu"] button')].map((one) => one.textContent)
  const unmount = () => {
    act(() => root.unmount())
    container.remove()
  }
  return { calls, press, menu, unmount }
}

describe('HostTeamActions', () => {
  it("adds a member to the host's lead, or starts a fresh lead when none runs", () => {
    const onAddMember = vi.fn()
    const live = mount(onAddMember)
    live.press('Add')
    expect(live.menu()).toEqual(['Add member…', 'New workspace'])
    live.press('Add member…')
    expect(onAddMember).toHaveBeenCalled()
    live.unmount()

    const none = mount(null)
    none.press('Add')
    expect(none.menu()).toEqual(['Start fresh lead…', 'New workspace'])
    none.press('Start fresh lead…')
    expect(none.calls.onStartFreshLead).toHaveBeenCalled()
    none.unmount()
  })

  it("lists the host's other places under More", () => {
    const { calls, press, menu, unmount } = mount(null)
    press('More')
    expect(menu()).toEqual(['Plugins', 'Tasks', 'Accounts'])
    press('Tasks')
    expect(calls.onOpenTasks).toHaveBeenCalled()
    unmount()
  })
})

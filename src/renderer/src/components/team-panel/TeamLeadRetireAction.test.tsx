// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TeamLeadRetireAction } from './TeamLeadRetireAction'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ''))
}))
const retire = vi.fn(async () => ({ kind: 'retired' }) as const)
vi.mock('./team-lead-retire', () => ({
  retireTeamLead: (...args: unknown[]) => retire(...(args as [])),
  teamLeadRetireFailureOf: () => null
}))
const refresh = vi.fn()
vi.mock('./use-team-panel-model', () => ({
  useTeamPanelTarget: () => ({ kind: 'local' }),
  refreshTeamPanelModel: () => refresh()
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  document.body.innerHTML = ''
  retire.mockClear()
  refresh.mockClear()
})

async function render(unproven: boolean) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  const lead = {
    name: 'Run home',
    terminalHandle: 'term_a',
    ...(unproven ? { unproven: true as const } : {})
  }
  await act(async () => root.render(<TeamLeadRetireAction lead={lead} />))
  return container
}

const buttonNamed = (container: HTMLElement, text: string) =>
  [...container.querySelectorAll('button')].find((one) => one.textContent === text)
const click = (button: Element | null | undefined) =>
  act(async () => (button as HTMLButtonElement).click())

// Why (ORCA-1479): a lead Orca cannot see running had no way out of the panel.
describe('TeamLeadRetireAction', () => {
  it('shows nothing for a lead the host proves running', async () => {
    expect((await render(false)).textContent).toBe('')
  })

  it('asks first, then retires the lead by its handle on the panel host', async () => {
    const container = await render(true)
    expect(container.textContent).toContain('Orca cannot see this lead running.')

    await click(buttonNamed(container, 'Retire'))
    expect(retire).not.toHaveBeenCalled()
    expect(container.textContent).toContain('Retire Run home?')
    await click(buttonNamed(container, 'Cancel'))
    expect(container.textContent).toContain('Orca cannot see this lead running.')

    await click(buttonNamed(container, 'Retire'))
    await click(buttonNamed(container, 'Retire'))
    expect(retire).toHaveBeenCalledWith({ kind: 'local' }, { lead: 'term_a' })
    expect(refresh).toHaveBeenCalledTimes(1)
  })
})

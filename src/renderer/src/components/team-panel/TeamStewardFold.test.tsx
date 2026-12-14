// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamSteward } from '../../../../shared/team-panel-steward'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? '')),
  getIntlLocale: () => 'en'
}))

const { TeamStewardFold } = await import('./TeamStewardFold')

const NOW = Date.now()
const step = (at: number, to: string) => ({
  at,
  moment: 'edit',
  from: 'Sonnet 5.5 · medium',
  to,
  applied: true,
  lift: 'raise' as const
})
const ROW: TeamSteward = {
  phase: 'implement',
  plan: 'following',
  steps: [step(NOW - 120_000, 'Opus 5.5 · medium'), step(NOW - 60_000, 'Opus 5.5 · high')]
}

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  document.body.innerHTML = ''
})

async function render(foldKey: string): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () => {
    root.render(<TeamStewardFold row={ROW} foldKey={foldKey} />)
  })
  return container
}

const toggle = (container: HTMLElement): HTMLButtonElement =>
  container.querySelector<HTMLButtonElement>('[data-team-steward-fold]')!

describe('TeamStewardFold', () => {
  it('is one collapsed line with the last change, and no log or explainer', async () => {
    const container = await render('lead-a')
    expect(toggle(container).getAttribute('aria-expanded')).toBe('false')
    expect(toggle(container).textContent).toContain('Opus 5.5 · high')
    expect(container.querySelectorAll('[data-team-steward-step]')).toHaveLength(0)
    expect(container.textContent).not.toContain('next turn')
  })

  it('expands the log in place on click and collapses on the next', async () => {
    const container = await render('lead-b')
    await act(async () => toggle(container).click())
    expect(toggle(container).getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelectorAll('[data-team-steward-step]')).toHaveLength(2)
    await act(async () => toggle(container).click())
    expect(container.querySelectorAll('[data-team-steward-step]')).toHaveLength(0)
  })

  it('remembers the choice per lead or member', async () => {
    const first = await render('member-c')
    await act(async () => toggle(first).click())
    const again = await render('member-c')
    expect(toggle(again).getAttribute('aria-expanded')).toBe('true')
    const other = await render('member-d')
    expect(toggle(other).getAttribute('aria-expanded')).toBe('false')
  })
})

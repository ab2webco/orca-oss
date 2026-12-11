// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OnboardingCheck } from './onboarding-checks'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ''))
}))

const { OnboardingCheckRow } = await import('./OnboardingCheckRow')

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  document.body.innerHTML = ''
})

async function render(
  check: OnboardingCheck,
  handlers: { onFix?: () => void; onRetry?: () => void } = {}
): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () => {
    root.render(
      <OnboardingCheckRow
        id="account"
        label="Agent account"
        check={check}
        okText="Ready"
        fixLabel="Sign in"
        onFix={handlers.onFix}
        onRetry={handlers.onRetry}
      />
    )
  })
  return container
}

const button = (container: HTMLElement, attr: string) =>
  container.querySelector<HTMLButtonElement>(`[${attr}]`)

describe('OnboardingCheckRow', () => {
  it('offers its fix and Reintentar on red, each calling its own handler', async () => {
    const onFix = vi.fn()
    const onRetry = vi.fn()
    const container = await render({ kind: 'fail', reason: 'signed-out' }, { onFix, onRetry })

    const row = container.querySelector('[data-onboarding-check="account"]')!
    expect(row.getAttribute('data-onboarding-check-state')).toBe('fail')
    expect(row.textContent).toContain('Signed out')
    button(container, 'data-onboarding-check-fix')!.click()
    button(container, 'data-onboarding-check-retry')!.click()
    expect(onFix).toHaveBeenCalledTimes(1)
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('says a read it could not make, with Reintentar and no fix', async () => {
    const container = await render({ kind: 'unknown' }, { onFix: vi.fn(), onRetry: vi.fn() })

    expect(container.textContent).toContain("Couldn't check")
    expect(button(container, 'data-onboarding-check-retry')).not.toBeNull()
    expect(button(container, 'data-onboarding-check-fix')).toBeNull()
  })

  it('shows no fix or Reintentar while green or checking', async () => {
    const green = await render({ kind: 'ok', detail: null }, { onFix: vi.fn(), onRetry: vi.fn() })
    expect(green.textContent).toContain('Ready')
    expect(button(green, 'data-onboarding-check-retry')).toBeNull()
    expect(button(green, 'data-onboarding-check-fix')).toBeNull()

    const busy = await render({ kind: 'checking' }, { onFix: vi.fn(), onRetry: vi.fn() })
    expect(busy.textContent).toContain('Checking')
    expect(button(busy, 'data-onboarding-check-retry')).toBeNull()
  })
})

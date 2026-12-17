// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { AGENT_STATUS_STALE_AFTER_MS } from '../../../../shared/agent-status-types'
import { agentNoNewsSince, SidebarRowAge } from './sidebar-row-age'

const NOW = Date.UTC(2026, 11, 17, 12, 0, 0)

describe('agentNoNewsSince', () => {
  it('returns the last news time of a working agent silent past the stale window', () => {
    const updatedAt = NOW - AGENT_STATUS_STALE_AFTER_MS - 60_000
    expect(agentNoNewsSince({ state: 'working', updatedAt }, NOW)).toBe(updatedAt)
  })

  it('stays null while the agent reported inside the window', () => {
    expect(agentNoNewsSince({ state: 'working', updatedAt: NOW - 5 * 60_000 }, NOW)).toBeNull()
  })

  it('stays null for an agent that is not working, however old its news', () => {
    const updatedAt = NOW - 3 * 3_600_000
    expect(agentNoNewsSince({ state: 'waiting', updatedAt }, NOW)).toBeNull()
    expect(agentNoNewsSince({ state: 'done', updatedAt }, NOW)).toBeNull()
    expect(agentNoNewsSince(undefined, NOW)).toBeNull()
  })
})

let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

function render(element: React.JSX.Element): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root?.render(element))
  return host.querySelector<HTMLElement>('[data-team-row-part="age"]')!
}

describe('SidebarRowAge', () => {
  it('shows time in the state, muted, while the agent keeps reporting', () => {
    const age = render(<SidebarRowAge since={NOW - 2 * 3_600_000} noNewsSince={null} now={NOW} />)
    expect(age.textContent).toBe('2 h')
    expect(age.hasAttribute('data-no-news')).toBe(false)
    expect(age.className).toContain('text-muted-foreground')
  })

  it('says how long the agent has been silent, in the warning tone, once it goes quiet', () => {
    const age = render(
      <SidebarRowAge since={NOW - 2 * 3_600_000} noNewsSince={NOW - 45 * 60_000} now={NOW} />
    )
    expect(age.textContent).toBe('No news · 45 min')
    expect(age.hasAttribute('data-no-news')).toBe(true)
    expect(age.className).toContain('text-status-warning')
    expect(age.getAttribute('aria-label')).toBe('No news for 45 min')
  })
})

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { HostViewSegments } from './HostViewSegments'

describe('HostViewSegments', () => {
  const mount = (active: 'team' | 'workspaces', needsYou: number) => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const onSelect = vi.fn()
    act(() =>
      root.render(<HostViewSegments active={active} needsYou={needsYou} onSelect={onSelect} />)
    )
    const tabs = [...container.querySelectorAll<HTMLElement>('[role="tab"]')]
    const unmount = () => {
      act(() => root.unmount())
      container.remove()
    }
    return { tabs, onSelect, unmount }
  }

  it('puts Team first, marks the picked view and counts what needs you', () => {
    const { tabs, onSelect, unmount } = mount('team', 2)

    expect(tabs.map((one) => one.getAttribute('aria-label'))).toEqual([
      'Team, 2 need you',
      'Workspaces'
    ])
    expect(tabs.map((one) => one.getAttribute('aria-selected'))).toEqual(['true', 'false'])
    act(() => tabs[1]?.click())
    expect(onSelect).toHaveBeenCalledWith('workspaces')
    unmount()
  })

  it('shows no count while nothing needs you', () => {
    const { tabs, unmount } = mount('workspaces', 0)

    expect(tabs[0]?.getAttribute('aria-label')).toBe('Team')
    expect(tabs[0]?.textContent).toBe('Team')
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('true')
    unmount()
  })
})

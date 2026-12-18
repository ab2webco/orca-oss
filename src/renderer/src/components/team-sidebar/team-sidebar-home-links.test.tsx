// @vitest-environment happy-dom
// ORCA-1783: with nothing waiting in this project but a question in another, the Team view's one
// line says so and opens All teams, instead of saying nothing.

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TeamSidebarNeedsYouLine } from './team-sidebar-home-links'

afterEach(cleanup)

const line = (): HTMLElement => document.querySelector('[data-team-sidebar-needs-you-line]')!

describe('Team view: the Needs you line', () => {
  it('names this project’s first question', () => {
    render(<TeamSidebarNeedsYouLine questions={[{ question: 'Merge now?' }]} onOpen={vi.fn()} />)
    expect(line().getAttribute('data-team-sidebar-needs-you-line')).toBe('')
    expect(line().textContent).toContain('1 needs you')
  })

  it('says the questions are another project’s and opens where they are answered', () => {
    const onOpen = vi.fn()
    render(
      <TeamSidebarNeedsYouLine
        questions={[{ question: 'Deploy tonight?' }, { question: 'Rename the app?' }]}
        elsewhere
        onOpen={onOpen}
      />
    )
    expect(line().getAttribute('data-team-sidebar-needs-you-line')).toBe('elsewhere')
    expect(line().textContent).toContain('2 need you in other projects')
    expect(line().textContent).toContain('Deploy tonight?')
    fireEvent.click(line())
    expect(onOpen).toHaveBeenCalledTimes(1)
  })
})

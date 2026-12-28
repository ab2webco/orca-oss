// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GameInboxQuestionGroup } from '@/components/game-inbox/use-other-game-inbox-groups'

vi.mock('@/i18n/i18n', () => ({ translate: (_key: string, fallback: string) => fallback }))
vi.mock('@/components/game-inbox/GameOwnerQuestionCard', () => ({
  GameOwnerQuestionCard: () => null
}))

const { TeamInboxOtherProjects } = await import('./team-panel-inbox-other-projects')

afterEach(cleanup)

const groups = [
  { key: 'docs', title: 'docs', host: null, questions: [{ id: 'q1' }], onAnswer: vi.fn() }
] as unknown as GameInboxQuestionGroup[]

const heading = (container: HTMLElement): string | null | undefined =>
  container.querySelector('[data-team-inbox-project="others"] button')?.textContent

describe('TeamInboxOtherProjects', () => {
  it('reads Other projects with its count in the Team panel inbox', () => {
    expect(
      heading(render(<TeamInboxOtherProjects groups={groups} placeholder="Answer" />).container)
    ).toBe('Other projects1')
  })

  // Why (ORCA-1783): with no workspace open it sat above the Projects group Others and read as it.
  it('takes the title its view gives it', () => {
    const { container } = render(
      <TeamInboxOtherProjects
        groups={groups}
        placeholder="Answer"
        title="Questions in other projects"
      />
    )
    expect(heading(container)).toBe('Questions in other projects1')
  })
})

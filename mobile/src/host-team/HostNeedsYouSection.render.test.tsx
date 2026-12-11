import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

import { button, NOW, question, texts } from '../team-drawer/team-sheet-render-fixtures'
import { hostNeedsYouOf } from './host-team-model'
import { HostNeedsYouSection } from './HostNeedsYouSection'

const projectWith = (ids: string[]) => [
  {
    repoId: 'web',
    repoName: 'web',
    worktreeId: 'web::/a',
    questions: ids.map((id, i) => ({
      ...question,
      id,
      question: `Question ${id}?`,
      askedAt: `2026-11-02T1${i}:00:00.000Z`
    }))
  }
]

describe('HostNeedsYouSection', () => {
  let container: HTMLDivElement
  let root: Root
  const onAnswer = vi.fn(async () => {})
  const onOpenInbox = vi.fn()
  const onOpenLead = vi.fn()

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    ;[onAnswer, onOpenInbox, onOpenLead].forEach((one) => one.mockClear())
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  const show = (ids: string[], waiting: string[] = [], focusedId: string | null = null) =>
    act(() =>
      root.render(
        <HostNeedsYouSection
          items={hostNeedsYouOf(projectWith(ids))}
          waiting={waiting.length > 0 ? { names: waiting, onOpen: onOpenLead } : null}
          now={NOW}
          onAnswer={onAnswer}
          onOpenInbox={onOpenInbox}
          onOpenLink={vi.fn()}
          focus={{ focusedId, shownId: focusedId, onSectionLayout: vi.fn(), onCardLayout: vi.fn() }}
        />
      )
    )

  it('counts every ask, names the member waiting in its terminal and opens its lead', () => {
    show(['a'], ['Nova'])

    expect(texts()).toEqual(expect.arrayContaining(['Needs you · 2', 'Question a?']))
    act(() => button('Nova is waiting on you').click())
    expect(onOpenLead).toHaveBeenCalledTimes(1)
  })

  it('answers a question in place through its project worktree', () => {
    show(['a'])

    act(() => button('Answer Yes').click())
    expect(onAnswer).toHaveBeenCalledWith('web::/a', 'a', { option: 1 })
  })

  it('shows the two longest-waiting questions and points to the Inbox for the rest', () => {
    show(['a', 'b', 'c'])

    expect(texts()).toEqual(expect.arrayContaining(['Question a?', 'Question b?']))
    expect(texts()).not.toContain('Question c?')
    act(() => button('1 more waiting in the Inbox').click())
    act(() => button('Inbox').click())
    expect(onOpenInbox).toHaveBeenCalledTimes(2)
  })

  it('drops the Inbox link while every question shows here', () => {
    show(['a', 'b'])

    expect(document.body.querySelector('[aria-label="Inbox"]')).toBeNull()
  })

  it("shows and marks the question a member's row points to, even past the first two", () => {
    show(['a', 'b', 'c'], [], 'c')

    expect(texts()).toEqual(expect.arrayContaining(['Question a?', 'Question b?', 'Question c?']))
    const marked = [...document.body.querySelectorAll('[aria-selected="true"]')]
    expect(marked.map((one) => one.textContent)).toEqual([expect.stringContaining('Question c?')])
  })

  it('draws nothing while nothing waits on you', () => {
    show([])

    expect(container.textContent).toBe('')
  })
})

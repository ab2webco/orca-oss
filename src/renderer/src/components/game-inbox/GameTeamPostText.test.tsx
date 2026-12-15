// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GameTeamPostText } from './GameTeamPostText'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('GameTeamPostText (ORCA-1754)', () => {
  it('draws Markdown: lists, bold and line breaks keep their shape', () => {
    const view = render(<GameTeamPostText text={'Done:\n\n- **one**\n- two'} />)
    expect(view.container.querySelectorAll('li')).toHaveLength(2)
    expect(view.container.querySelector('strong')?.textContent).toBe('one')
  })

  it('cuts a long post with Show more, and opens it whole', () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(400)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(120)
    const view = render(<GameTeamPostText text={'long\n\n'.repeat(30)} />)
    const more = view.getByRole('button', { name: 'Show more' })
    expect(more.getAttribute('aria-expanded')).toBe('false')

    act(() => fireEvent.click(more))

    expect(view.getByRole('button', { name: 'Show less' }).getAttribute('aria-expanded')).toBe(
      'true'
    )
  })

  it('drops a commit SHA where the person reads', () => {
    const view = render(<GameTeamPostText text="Fixed at 7e6cbafcb30, green." />)
    expect(view.container.textContent).toContain('Fixed, green.')
  })
})

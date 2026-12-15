// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GameTeamComposer, gameTeamComposerTarget } from './GameTeamComposer'

const MEMBERS = [
  { ticket: 'ORCA-1', name: 'Bramble' },
  { ticket: 'ORCA-2', name: 'Nibbles' }
]

afterEach(cleanup)

function renderComposer(mentions = true) {
  const onPost = vi.fn(async () => {})
  const view = render(
    <GameTeamComposer members={MEMBERS} mentions={mentions} ticket={null} onPost={onPost} />
  )
  const box = view.getByRole('textbox', { name: 'Your message to the team' }) as HTMLTextAreaElement
  const type = (text: string) =>
    fireEvent.change(box, { target: { value: text, selectionStart: text.length } })
  return { view, box, type, onPost }
}

describe('GameTeamComposer (ORCA-1754)', () => {
  it('writes to the team by default and to one member named with @', async () => {
    const { view, type, box, onPost } = renderComposer()
    expect(view.container.querySelector('[data-team-composer-to="team"]')).not.toBeNull()

    type('@Nibbles rebase first')
    expect(view.container.querySelector('[data-team-composer-to="ORCA-2"]')?.textContent).toBe(
      'To @Nibbles; the lead sees it too'
    )
    act(() => fireEvent.keyDown(box, { key: 'Enter' }))

    await waitFor(() =>
      expect(onPost).toHaveBeenCalledWith({ text: '@Nibbles rebase first', to: 'ORCA-2' })
    )
  })

  it('lists the members when @ is typed and puts the picked name in the text', () => {
    const { view, type, box } = renderComposer()
    type('ask @br')

    const list = view.getByRole('listbox', { name: 'Members' })
    expect(list.textContent).toContain('Bramble')
    expect(list.textContent).not.toContain('Nibbles')
    act(() => fireEvent.keyDown(box, { key: 'Enter' }))

    expect(box.value).toBe('ask @Bramble ')
    expect(view.queryByRole('listbox')).toBeNull()
  })

  // Why: CI typed a key before the pick's frame ran, and the stale caret put it last ("old the merge…h").
  it('keeps keys typed right after a pick in order', () => {
    const frames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback)
      return frames.length
    })
    const { type, box } = renderComposer()
    type('@br')
    act(() => fireEvent.keyDown(box, { key: 'Enter' }))
    expect(box.value).toBe('@Bramble ')

    type('@Bramble h')
    box.setSelectionRange(10, 10)
    act(() => frames.forEach((frame) => frame(0)))

    expect(box.selectionStart).toBe(10)
    vi.restoreAllMocks()
  })

  // Why: an older host strips `to`; the post then goes to the lead, which passes it on.
  it('sends to the team when the host cannot take @mentions, or two members are named', () => {
    expect(gameTeamComposerTarget('@Nibbles hi', MEMBERS, false)).toBeNull()
    expect(gameTeamComposerTarget('@Nibbles and @Bramble', MEMBERS, true)).toBeNull()
    expect(gameTeamComposerTarget('@ORCA-1 hi', MEMBERS, true)).toBe('ORCA-1')
  })
})

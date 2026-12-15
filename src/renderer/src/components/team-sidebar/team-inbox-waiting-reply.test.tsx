// @vitest-environment happy-dom

import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GameWaitingItem } from '../../../../shared/orchestrator-game-inbox-threads'
import { TeamInboxWaitingReply } from './team-inbox-waiting-reply'

const item: GameWaitingItem = {
  id: 'msg_1',
  ticket: 'ORCA-1',
  kind: 'question',
  subject: 'Port',
  body: 'Which port?',
  at: '2026-12-10T10:00:00Z',
  answerer: 'lead',
  options: ['3000', '8080']
}

afterEach(cleanup)

describe('TeamInboxWaitingReply', () => {
  // Why: the owner saw only Answer on a member's question that came with choices.
  it('answers a question with options in one click, and still offers a typed answer', async () => {
    const onReply = vi.fn(() => Promise.resolve())
    const view = render(
      <TeamInboxWaitingReply
        item={item}
        placeholder="Your answer"
        onReply={onReply}
        onDismiss={() => Promise.resolve()}
      />
    )

    fireEvent.click(view.getByRole('button', { name: '8080' }))

    await waitFor(() => expect(onReply).toHaveBeenCalledWith('8080'))
    expect(view.getByRole('button', { name: '3000' })).toBeTruthy()
    // ORCA-1754: with options, the typed answer is Other.
    expect(view.getByRole('button', { name: 'Other' })).toBeTruthy()
  })

  // Why: the owner wants the asker's pick to stand out among the options (ORCA-1754).
  it('marks the recommended option and answers with its label alone', async () => {
    const onReply = vi.fn(() => Promise.resolve())
    const view = render(
      <TeamInboxWaitingReply
        item={{ ...item, options: ['3000 (Recommended)', '8080'] }}
        placeholder="Your answer"
        onReply={onReply}
        onDismiss={() => Promise.resolve()}
      />
    )

    const pick = view.container.querySelector('[data-team-inbox-option="3000"]')
    expect(pick?.hasAttribute('data-recommended')).toBe(true)
    expect(pick?.textContent).toContain('Recommended')
    fireEvent.click(pick!)
    await waitFor(() => expect(onReply).toHaveBeenCalledWith('3000'))
  })

  it('offers Answer when the question came with no options', () => {
    const view = render(
      <TeamInboxWaitingReply
        item={{ ...item, options: undefined }}
        placeholder="Your answer"
        onReply={() => Promise.resolve()}
        onDismiss={() => Promise.resolve()}
      />
    )

    expect(view.getByRole('button', { name: 'Answer' })).toBeTruthy()
    expect(view.queryByRole('button', { name: 'Other' })).toBeNull()
  })

  it('offers only Dismiss on a stuck question, options or not', () => {
    const view = render(
      <TeamInboxWaitingReply
        item={{ ...item, stuck: 'gone_sender' }}
        placeholder="Your answer"
        onReply={() => Promise.resolve()}
        onDismiss={() => Promise.resolve()}
      />
    )

    expect(view.queryByRole('button', { name: '3000' })).toBeNull()
    expect(view.queryByRole('button', { name: 'Other' })).toBeNull()
  })
})

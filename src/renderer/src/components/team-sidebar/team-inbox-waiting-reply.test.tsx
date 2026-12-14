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
    expect(view.getByRole('button', { name: 'Answer' })).toBeTruthy()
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
    expect(view.queryByRole('button', { name: 'Answer' })).toBeNull()
  })
})

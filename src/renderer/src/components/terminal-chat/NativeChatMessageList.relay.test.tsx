// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { NativeChatMessage } from '../../../../shared/native-chat-types'
import type { NativeChatLiveSession } from './use-native-chat-live-session'
import { NativeChatMessageList } from './NativeChatMessageList'

afterEach(cleanup)

function sessionOf(messages: NativeChatMessage[]): NativeChatLiveSession {
  return {
    messages,
    hasMore: false,
    loadingEarlier: false,
    loadEarlier: () => {},
    readPhase: 'ready'
  } as unknown as NativeChatLiveSession
}

const LEAD_WATCH =
  'The orca-game plugin sent a message:\nOrca: the orca-game mod runs your lead watch.\n\nreport Toad worker_done ORCA-1687 read: msg_1'

describe('NativeChatMessageList relay rows (ORCA-1687)', () => {
  it("folds a plugin's prompt into one closed row and keeps the person's message as a bubble", () => {
    render(
      <NativeChatMessageList
        session={sessionOf([
          {
            id: 'watch',
            role: 'user',
            blocks: [{ type: 'text', text: LEAD_WATCH }],
            timestamp: 1,
            source: 'transcript',
            origin: { kind: 'plugin', name: 'orca-game' }
          },
          {
            id: 'ask',
            role: 'user',
            blocks: [{ type: 'text', text: 'How is ORCA-1687 going?' }],
            timestamp: 2,
            source: 'transcript',
            origin: { kind: 'human' }
          }
        ])}
        isWorking={false}
        expandSignal={false}
        fontScale={1}
      />
    )

    const row = screen.getByRole('button', { name: /orca-game plugin/ })
    expect(row).toHaveAttribute('aria-expanded', 'false')
    expect(row).toHaveTextContent('report Toad worker_done ORCA-1687 read: msg_1')
    expect(screen.queryByText(/runs your lead watch/)).toBeNull()
    expect(screen.getByText('How is ORCA-1687 going?')).toBeInTheDocument()

    fireEvent.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(/runs your lead watch/)).toBeInTheDocument()
  })
})

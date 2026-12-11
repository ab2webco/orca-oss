// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativeChatPlanApprovalCard } from './NativeChatPlanApprovalCard'
import { readPlanMenuFromScreen } from './native-chat-plan-menu'
import { parseApprovalFromStatus } from './native-chat-interactive-prompt'

vi.mock('@/components/sidebar/CommentMarkdown', () => ({
  default: ({ content }: { content: string }) => <div data-testid="plan-body">{content}</div>
}))

const ESC = String.fromCharCode(27)
const MENU = readPlanMenuFromScreen(
  [
    'Would you like to proceed?',
    '❯ 1. Yes, and use auto mode',
    '  2. Yes, manually approve edits',
    '  3. Tell Claude what to change'
  ].join('\n')
)
const approval = parseApprovalFromStatus(
  JSON.stringify({ approval: { tool: 'ExitPlanMode', plan: '## Plan\n1. Edit README.md' } })
)!

afterEach(cleanup)

describe('NativeChatPlanApprovalCard', () => {
  it('shows the plan and the menu rows by what they do, and sends the row digit', () => {
    const onChoose = vi.fn()
    render(
      <NativeChatPlanApprovalCard
        approval={approval}
        menu={MENU}
        onChoose={onChoose}
        onFeedback={vi.fn()}
      />
    )
    expect(screen.getByText('Approve this plan?')).toBeInTheDocument()
    expect(screen.getByTestId('plan-body')).toHaveTextContent('Edit README.md')
    fireEvent.click(screen.getByRole('button', { name: 'Approve, then review each edit' }))
    expect(onChoose).toHaveBeenCalledWith('2')
    fireEvent.click(screen.getByRole('button', { name: 'Approve and use auto mode' }))
    expect(onChoose).toHaveBeenCalledWith('1')
  })

  it('rejects the plan with ESC', () => {
    const onChoose = vi.fn()
    render(
      <NativeChatPlanApprovalCard
        approval={approval}
        menu={MENU}
        onChoose={onChoose}
        onFeedback={vi.fn()}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Keep planning' }))
    expect(onChoose).toHaveBeenCalledWith(ESC)
  })

  it('collects feedback, then hands the feedback row and the text over', () => {
    const onFeedback = vi.fn()
    render(
      <NativeChatPlanApprovalCard
        approval={approval}
        menu={MENU}
        onChoose={vi.fn()}
        onFeedback={onFeedback}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Request changes' }))
    const send = screen.getByRole('button', { name: 'Send feedback' })
    expect(send).toBeDisabled()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Also add tests' } })
    fireEvent.click(send)
    expect(onFeedback).toHaveBeenCalledWith('3', 'Also add tests')
  })

  it('approves with the first row until the menu has been read', () => {
    const onChoose = vi.fn()
    render(
      <NativeChatPlanApprovalCard
        approval={approval}
        menu={null}
        onChoose={onChoose}
        onFeedback={vi.fn()}
      />
    )
    expect(screen.queryByRole('button', { name: 'Request changes' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Approve plan' }))
    expect(onChoose).toHaveBeenCalledWith('1')
  })
})

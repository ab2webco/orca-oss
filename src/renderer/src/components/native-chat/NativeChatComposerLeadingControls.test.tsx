// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'

vi.mock('./NativeChatPermissionModePill', () => ({
  NativeChatPermissionModeSlot: () => <span data-testid="mode-slot" />
}))

import { NativeChatComposerLeadingControls } from './NativeChatComposerLeadingControls'

afterEach(cleanup)

function renderControls(agent: string, isWorking = false) {
  const onCommand = vi.fn()
  render(
    <TooltipProvider>
      <NativeChatComposerLeadingControls
        agent={agent}
        terminalTabId="tab-1"
        targetPtyId="pty-1"
        readTerminalScreen={undefined}
        isWorking={isWorking}
        disabled={false}
        onCommand={onCommand}
      />
    </TooltipProvider>
  )
  return { onCommand }
}

describe('NativeChatComposerLeadingControls', () => {
  it("opens Claude's past conversations with /resume, through the slash picker's own path", () => {
    const { onCommand } = renderControls('claude')
    fireEvent.click(screen.getByRole('button', { name: 'Past conversations' }))
    expect(onCommand).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'command', name: 'resume' })
    )
    expect(screen.getByTestId('mode-slot')).toBeInTheDocument()
  })

  it('offers no history button for another agent or while Claude works', () => {
    renderControls('codex')
    expect(screen.queryByRole('button', { name: 'Past conversations' })).toBeNull()
    cleanup()
    renderControls('claude', true)
    expect(screen.getByRole('button', { name: 'Past conversations' })).toBeDisabled()
  })
})

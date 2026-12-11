// @vitest-environment happy-dom

import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppState } from '@/store'
import { WorkspaceBoardButton } from './WorkspaceBoardButton'

const mocks = vi.hoisted(() => ({ state: { keybindings: {} } as Partial<AppState> }))

vi.mock('@/store', () => ({
  useAppStore: (selector: (state: Partial<AppState>) => unknown) => selector(mocks.state)
}))

// Why always shown: the tooltip's words are what this test reads.
vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: ReactNode }) => (
    <span data-testid="tip">{children}</span>
  )
}))

const roots: Root[] = []

async function render(props: {
  open?: boolean
  preview?: boolean
  onToggle?: () => void
}): Promise<HTMLDivElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () => {
    root.render(
      <WorkspaceBoardButton
        open={props.open ?? false}
        preview={props.preview ?? false}
        onToggle={props.onToggle ?? vi.fn()}
      />
    )
  })
  return container
}

describe('WorkspaceBoardButton', () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    mocks.state = { keybindings: {} }
  })

  afterEach(() => {
    roots.splice(0).forEach((root) => act(() => root.unmount()))
    document.body.replaceChildren()
  })

  it('toggles the board and says whether it is open', async () => {
    const onToggle = vi.fn()
    const closed = await render({ onToggle })
    const button = closed.querySelector<HTMLButtonElement>('[data-workspace-board-trigger]')!
    expect(button.getAttribute('aria-pressed')).toBe('false')
    expect(closed.querySelector('[data-testid="tip"]')!.textContent).toBe('Workspace board')
    await act(async () => button.click())
    expect(onToggle).toHaveBeenCalledTimes(1)

    const open = await render({ open: true })
    expect(open.querySelector('[data-workspace-board-trigger]')!.getAttribute('aria-pressed')).toBe(
      'true'
    )
    expect(open.querySelector('[data-testid="tip"]')!.textContent).toBe('Close workspace board')
  })

  it('lights up while a dragged card previews the board', async () => {
    const container = await render({ preview: true })
    expect(
      container
        .querySelector('[data-workspace-board-trigger]')!
        .getAttribute('data-workspace-board-preview')
    ).toBe('true')
  })

  it('names its shortcut only when the person bound one', async () => {
    const unbound = await render({})
    expect(unbound.querySelector('[data-workspace-board-shortcut]')).toBeNull()

    mocks.state = { keybindings: { 'workspace.openBoard': ['Mod+Shift+B'] } }
    const bound = await render({})
    expect(bound.querySelector('[data-workspace-board-shortcut]')!.textContent).not.toBe('')
  })
})

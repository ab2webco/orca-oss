// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { TooltipProvider } from '@/components/ui/tooltip'
import { renderNewTabCreateIconRow, type NewTabCreateIconRowItem } from './NewTabCreateIconRow'

vi.mock('@/hooks/useShortcutLabel', () => ({
  useShortcutKeyComboDetails: (actionId: string) =>
    actionId === 'tab.newTerminal' ? [{ keys: ['⌘', 'T'], doubleTap: false }] : []
}))

const ICON = <svg aria-hidden />

function renderRow(items: NewTabCreateIconRowItem[], closeMenu = vi.fn()): void {
  render(
    <TooltipProvider>
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger>+</DropdownMenuTrigger>
        <DropdownMenuContent>{renderNewTabCreateIconRow(items, closeMenu)}</DropdownMenuContent>
      </DropdownMenu>
    </TooltipProvider>
  )
}

const ITEMS = (): NewTabCreateIconRowItem[] => [
  {
    id: 'terminal',
    label: 'New Terminal',
    icon: ICON,
    actionId: 'tab.newTerminal',
    onSelect: vi.fn()
  },
  {
    id: 'browser',
    label: 'New Browser Tab',
    icon: ICON,
    actionId: 'tab.newBrowser',
    onSelect: vi.fn()
  },
  { id: 'shortcuts', label: 'Edit shortcuts…', icon: ICON, onSelect: vi.fn() }
]

const icon = (name: string) => screen.getByRole('menuitem', { name })

afterEach(cleanup)

// Why (ORCA-1701): upstream 1.4.304 draws the create actions as one row of icons, not labelled rows.
describe('renderNewTabCreateIconRow', () => {
  it('draws every action as an icon named by its label, side by side in one row', () => {
    renderRow(ITEMS())

    const row = icon('New Terminal').parentElement!
    expect(row.className).toContain('flex')
    expect(Array.from(row.children).map((one) => one.textContent)).toEqual([
      'New Terminal',
      'New Browser Tab',
      'Edit shortcuts…'
    ])
    // Why: the label is only for assistive tech and e2e; the row shows icons alone.
    expect(icon('New Terminal').querySelector('span')!.className).toContain('sr-only')
  })

  it('runs the action an icon stands for', () => {
    const items = ITEMS()
    renderRow(items)

    fireEvent.click(icon('New Browser Tab'))

    expect(items[1].onSelect).toHaveBeenCalledTimes(1)
    expect(items[0].onSelect).not.toHaveBeenCalled()
  })

  it('walks the row with Left and Right and stops at its ends', () => {
    renderRow(ITEMS())

    act(() => icon('New Terminal').focus())
    fireEvent.keyDown(icon('New Terminal'), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(icon('New Browser Tab'))
    fireEvent.keyDown(icon('New Browser Tab'), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(icon('Edit shortcuts…'))
    fireEvent.keyDown(icon('Edit shortcuts…'), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(icon('Edit shortcuts…'))
    fireEvent.keyDown(icon('Edit shortcuts…'), { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(icon('New Browser Tab'))
  })

  // Why (ORCA-1701): shortcuts left the rows for the tooltips, as upstream shows them.
  it("names the icon and its shortcut keys in the icon's tooltip", async () => {
    renderRow(ITEMS())

    act(() => icon('New Terminal').focus())

    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip.textContent).toContain('New Terminal')
    expect(tooltip.textContent).toContain('⌘')
    expect(tooltip.textContent).toContain('T')
  })

  // Why: an open tooltip is the top layer, so Escape closed only it and left the menu open.
  it('closes the menu on Escape while an icon shows its tooltip', async () => {
    const closeMenu = vi.fn()
    renderRow(ITEMS(), closeMenu)
    act(() => icon('New Terminal').focus())
    await screen.findByRole('tooltip')

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })

    expect(closeMenu).toHaveBeenCalledTimes(1)
  })
})

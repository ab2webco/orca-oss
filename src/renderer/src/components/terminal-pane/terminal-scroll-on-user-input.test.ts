import { describe, expect, it, vi } from 'vitest'
import type { PaneManager, ManagedPane } from '@/lib/pane-manager/pane-manager'
import { getDefaultSettings } from '../../../../shared/constants'
import { applyTerminalAppearance } from './terminal-appearance'

function apply(terminalScrollOnUserInput: boolean): { scrollOnUserInput?: boolean } {
  const options: { scrollOnUserInput?: boolean } = {}
  const terminal = { options, cols: 80, rows: 24 } as unknown as ManagedPane['terminal']
  const pane = { id: 1, terminal } as ManagedPane
  const manager = {
    getPanes: () => [pane],
    setPaneLigaturesEnabled: vi.fn(),
    setPaneStyleOptions: vi.fn()
  } as unknown as PaneManager
  applyTerminalAppearance(
    manager,
    { ...getDefaultSettings('/tmp'), terminalScrollOnUserInput },
    false,
    new Map(),
    new Map(),
    'false',
    new Map(),
    new Map()
  )
  return options
}

describe('terminal scroll on user input', () => {
  it('jumps to the latest output on typing by default, and stays put when the person turns it off', () => {
    expect(getDefaultSettings('/tmp').terminalScrollOnUserInput).toBe(true)
    expect(apply(true).scrollOnUserInput).toBe(true)
    expect(apply(false).scrollOnUserInput).toBe(false)
  })
})

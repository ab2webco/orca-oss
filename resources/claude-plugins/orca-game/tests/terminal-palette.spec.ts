import { afterEach, describe, expect, it } from 'vitest'

import {
  setTerminalAppearance,
  setTerminalStatusColors,
  terminalPalette,
  terminalStatusColorsOf
} from '../hooks/terminal-palette'

// ORCA-1182 Proposal A: each state in the person's status colour; the defaults draw V30's exact values.
const NEEDS_YOU_PURPLE = { dark: { attention: '#c084fc' }, light: { attention: '#7e22ce' } }

afterEach(() => {
  setTerminalStatusColors({})
  setTerminalAppearance('dark')
})

describe('the agent terminal palette', () => {
  it("draws V30's values in dark with the default status colours, working in its blue", () => {
    setTerminalAppearance('dark')
    expect(terminalPalette()).toEqual({
      head: '#e6e8ec',
      dim: '#8b93a1',
      rule: '#5a5d64',
      ask: '#ffb7b8',
      askRule: '#614f55',
      working: '#4fc3f7',
      waiting: '#ff6568',
      done: '#8fce8f',
      failure: '#ff6568',
      warn: '#f5b342'
    })
  })

  it("draws the panel's light status colours in light, the question heading tinted 80% over black", () => {
    setTerminalAppearance('light')
    expect(terminalPalette()).toMatchObject({
      head: '#0a0a0a',
      dim: '#737373',
      ask: '#b80212',
      working: '#0369a1',
      waiting: '#e40014',
      done: '#15803d',
      failure: '#e40014',
      warn: '#b45309'
    })
  })

  it('follows a changed Needs you: marks as set, the question heading tinted toward the text', () => {
    expect(setTerminalStatusColors(NEEDS_YOU_PURPLE)).toBe(true)
    expect(terminalPalette()).toMatchObject({
      ask: '#d5bbf3',
      waiting: '#c084fc',
      failure: '#c084fc',
      done: '#8fce8f'
    })
    setTerminalAppearance('light')
    expect(terminalPalette()).toMatchObject({ ask: '#671da7', waiting: '#7e22ce' })
  })

  it('draws a changed Verified as set, and a reset to the defaults brings V30 back', () => {
    setTerminalStatusColors({ dark: { success: '#22c55e' } })
    expect(terminalPalette().done).toBe('#22c55e')
    expect(setTerminalStatusColors({ dark: { success: '#34d399' } })).toBe(true)
    expect(terminalPalette().done).toBe('#8fce8f')
  })

  it('asks for no redraw when the colours of the look on screen did not change', () => {
    expect(setTerminalStatusColors({ light: { attention: '#7e22ce' } })).toBe(false)
  })

  it('keeps only #rrggbb tones of known looks, and nothing from an older Orca', () => {
    expect(terminalStatusColorsOf(undefined)).toEqual({})
    expect(terminalStatusColorsOf({ dark: { info: 'blue' }, dim: { info: '#000000' } })).toEqual({})
    expect(
      terminalStatusColorsOf({ dark: { info: '#4FC3F7', idle: 3 }, light: { warning: '#b45309' } })
    ).toEqual({ statusColors: { dark: { info: '#4fc3f7' }, light: { warning: '#b45309' } } })
  })
})

import { describe, expect, it } from 'vitest'
import screens from './__fixtures__/claude-model-picker.json'
import {
  findClaudePickerRow,
  readClaudeModelPicker
} from '../../../../shared/claude-model-picker-screen'
import { screenTextFromSerialized } from '../../../../shared/native-chat-tui-panel'

// Claude Code's /model picker at 100x40 as xterm's serialize addon returns it, captured from
// 2.1.346 and 2.1.250 on a signed-out throwaway config dir (ORCA-1719).
const read = (name: keyof typeof screens) =>
  readClaudeModelPicker(screenTextFromSerialized(screens[name]))

describe('readClaudeModelPicker', () => {
  it('reads the rows, the selected one, its effort and the session-only key (2.1.346)', () => {
    expect(read('open346')).toEqual({
      rows: [
        { label: 'Default (recommended)', current: true, selected: true },
        { label: 'Opus', current: false, selected: false },
        { label: 'Fable', current: false, selected: false },
        { label: 'Sonnet', current: false, selected: false },
        { label: 'Haiku', current: false, selected: false }
      ],
      effort: 'medium',
      hasSessionOnlyKey: true
    })
  })

  it('follows the cursor and the effort as the arrows move them', () => {
    const moved = read('moved346')
    expect(moved?.rows.findIndex((row) => row.selected)).toBe(3)
    expect(moved?.effort).toBe('low')
    expect(read('xhigh346')?.effort).toBe('xhigh')
    expect(read('max346')?.effort).toBe('max')
  })

  it('opens on the model this session switched to, ticked', () => {
    const reopened = read('reopen346')
    expect(reopened?.rows[3]).toEqual({ label: 'Sonnet', current: true, selected: true })
  })

  it("reads 2.1.250's rows and wording, which differ", () => {
    const picker = read('open250')
    expect(picker?.rows.map((row) => row.label)).toEqual([
      'Default (recommended)',
      'Opus (1M context)',
      'Sonnet',
      'Haiku'
    ])
    expect(picker?.effort).toBe('high')
    expect(picker?.hasSessionOnlyKey).toBe(true)
  })

  it('finds the session-only key in a narrow pane, where Claude wraps the hint, even mid-phrase (ORCA-1720)', () => {
    // 2.1.325 at 50 columns, the phone's pane: `s to use this` / `session only · Esc to cancel`.
    expect(read('open325w50')).toMatchObject({ effort: 'medium', hasSessionOnlyKey: true })
    // 2.1.346 at 50 columns: `s to use this session only · enter to save ·` / `esc to cancel`.
    const phone = read('open346w50')
    expect(phone).toMatchObject({ effort: 'medium', hasSessionOnlyKey: true })
    expect(findClaudePickerRow(phone!, { id: 'default', label: 'Default' })).toBe(0)
    expect(findClaudePickerRow(phone!, { id: 'opus', label: 'Opus' })).toBe(3)
    expect(read('open325w120')).toMatchObject({ effort: 'medium', hasSessionOnlyKey: true })
  })

  it('reads the end of the hint when the wrap splits `to cancel` itself', () => {
    const text = screenTextFromSerialized(screens.open346).replace(
      'esc to cancel',
      'esc to\ncancel'
    )
    expect(readClaudeModelPicker(text)?.hasSessionOnlyKey).toBe(true)
  })

  it('reads no picker once it closed', () => {
    expect(read('idle346')).toBeNull()
    expect(readClaudeModelPicker(null)).toBeNull()
  })

  it('has no session-only key when the hint does not offer one', () => {
    const text = screenTextFromSerialized(screens.open346).replace(
      ' s to use this session only ·',
      ''
    )
    expect(readClaudeModelPicker(text)?.hasSessionOnlyKey).toBe(false)
  })
})

describe('findClaudePickerRow', () => {
  const picker = read('open250')!

  it("finds a row by the CLI's own label or by the model id", () => {
    expect(findClaudePickerRow(picker, { id: 'opus[1m]', label: 'Opus (1M context)' })).toBe(1)
    expect(findClaudePickerRow(picker, { id: 'sonnet', label: 'Sonnet' })).toBe(2)
    expect(findClaudePickerRow(picker, { id: 'default', label: 'Default' })).toBe(0)
  })

  it('finds no row for a model this CLI does not list', () => {
    expect(findClaudePickerRow(picker, { id: 'fable', label: 'Fable' })).toBeNull()
  })
})

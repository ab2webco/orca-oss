// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SessionOptionSelectChoice } from '../../../../shared/native-chat-session-options'
import { NativeChatModelCombobox } from './NativeChatModelCombobox'

const CHOICES: SessionOptionSelectChoice[] = [
  {
    value: 'sonnet',
    label: 'Sonnet',
    description: 'Sonnet 5.5 · Most efficient for simpler tasks'
  },
  { value: 'opus', label: 'Opus 5.5', description: 'Opus 5.5 · For complex work' },
  { value: 'haiku', label: 'Haiku', description: 'Haiku 5.5 · Fastest for quick answers' },
  { value: 'claude-opus-4-8', label: 'Opus 4.8' }
]

function renderCombobox(
  overrides: Partial<React.ComponentProps<typeof NativeChatModelCombobox>> = {}
) {
  const onSelect = vi.fn()
  render(
    <NativeChatModelCombobox
      choices={CHOICES}
      currentValue="opus"
      readOnly={false}
      readOnlyReason={null}
      busy={false}
      onSelect={onSelect}
      {...overrides}
    />
  )
  return { onSelect }
}

const rowNames = () =>
  screen
    .getAllByRole('option')
    .map((row) => row.textContent?.trim())
    .filter(Boolean)

afterEach(() => cleanup())

describe('NativeChatModelCombobox', () => {
  it('lists the host rows in order and checks the current one', () => {
    renderCombobox()
    expect(rowNames()).toEqual(['Sonnet', 'Opus 5.5', 'Haiku', 'Opus 4.8'])
    const current = screen.getByRole('option', { name: 'Opus 5.5' })
    expect(current.getAttribute('aria-current')).toBe('true')
    expect(current.querySelector('svg')).not.toBeNull()
    expect(screen.getByRole('option', { name: 'Sonnet' }).querySelector('svg')).toBeNull()
  })

  it('picks another model and ignores a pick of the current one', () => {
    const { onSelect } = renderCombobox()
    fireEvent.click(screen.getByRole('option', { name: 'Opus 5.5' }))
    expect(onSelect).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('option', { name: 'Haiku' }))
    expect(onSelect).toHaveBeenCalledWith('haiku')
  })

  it('searches ids, names and descriptions in the host order', () => {
    renderCombobox()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'opus' } })
    expect(rowNames()).toEqual(['Opus 5.5', 'Opus 4.8'])
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'quick answers' } })
    expect(rowNames()).toEqual(['Haiku'])
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'gemini' } })
    expect(screen.getByText('No models match your search.')).toBeTruthy()
  })

  it('keeps rows listed but unpickable when the model cannot change, and says why', () => {
    const { onSelect } = renderCombobox({ readOnly: true, readOnlyReason: 'Busy elsewhere' })
    expect(screen.getByText('Busy elsewhere')).toBeTruthy()
    fireEvent.click(screen.getByRole('option', { name: 'Haiku' }))
    expect(onSelect).not.toHaveBeenCalled()
  })
})

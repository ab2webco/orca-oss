// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SessionOptionDescriptor } from '../../../../shared/native-chat-session-options'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, values?: Record<string, string | number>) =>
    values
      ? Object.entries(values).reduce(
          (text, [name, value]) => text.replaceAll(`{{${name}}}`, String(value)),
          fallback
        )
      : fallback
}))

vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipContent: () => null
}))

import { NativeChatModelPicker } from './NativeChatModelPicker'
import { modelPickerLayout } from './native-chat-model-picker-model'

const MODELS = [
  { value: 'opus-5-5', label: 'Opus 5.5' },
  { value: 'sonnet-5-5', label: 'Sonnet 5.5' },
  { value: 'haiku-5-5', label: 'Haiku 5.5' },
  { value: 'opus-4-8', label: 'Opus 4.8' },
  { value: 'sonnet-4-6', label: 'Sonnet 4.6' },
  { value: 'haiku-4-5', label: 'Haiku 4.5' }
]

const snapshot: SessionOptionDescriptor[] = [
  {
    id: 'model',
    label: 'Model',
    category: 'model',
    kind: { type: 'select', currentValue: 'opus-5-5', choices: MODELS },
    valueSource: 'applied',
    settable: true
  },
  {
    id: 'effort',
    label: 'Effort',
    category: 'thought_level',
    kind: {
      type: 'select',
      currentValue: 'medium',
      choices: [
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' }
      ]
    },
    valueSource: 'applied',
    settable: true
  },
  {
    id: 'fastMode',
    label: 'Fast mode',
    category: 'mode',
    kind: { type: 'boolean', currentValue: false },
    valueSource: 'applied',
    settable: true
  }
]

function setup(isWorking = false) {
  const setOption = vi.fn().mockResolvedValue({ snapshot })
  const surface = {
    getSnapshot: () => snapshot,
    setOption,
    invokeAction: vi.fn(),
    subscribe: vi.fn(() => vi.fn())
  }
  const layout = modelPickerLayout(snapshot)
  if (!layout) {
    throw new Error('snapshot should fit the combined picker')
  }
  render(<NativeChatModelPicker surface={surface} layout={layout} isWorking={isWorking} />)
  return { setOption }
}

afterEach(cleanup)

describe('NativeChatModelPicker', () => {
  it('shows model · effort on the trigger and lists the newest models with the rest folded', () => {
    setup()
    const trigger = screen.getByRole('button', { name: 'Model Opus 5.5 · Medium' })
    fireEvent.click(trigger)
    expect(screen.getAllByRole('radio').map((radio) => radio.textContent)).toEqual([
      'Opus 5.5',
      'Sonnet 5.5',
      'Haiku 5.5',
      'Opus 4.8'
    ])
    expect(screen.getByRole('radio', { name: 'Opus 5.5' })).toHaveAttribute('aria-checked', 'true')

    fireEvent.click(screen.getByRole('button', { name: /More models \(2\)/ }))
    expect(screen.getByRole('radio', { name: 'Haiku 4.5' })).toBeInTheDocument()
  })

  it('searches across every model, including the folded ones', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: /Model Opus 5.5/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Search models' }), {
      target: { value: 'haiku' }
    })
    expect(screen.getAllByRole('radio').map((radio) => radio.textContent)).toEqual([
      'Haiku 5.5',
      'Haiku 4.5'
    ])
    expect(screen.queryByRole('slider')).toBeNull()

    fireEvent.change(screen.getByRole('textbox', { name: 'Search models' }), {
      target: { value: 'zzz' }
    })
    expect(screen.getByText('No models match')).toBeInTheDocument()
  })

  it('applies a picked model, an effort step and a toggle through the surface', async () => {
    const { setOption } = setup()
    fireEvent.click(screen.getByRole('button', { name: /Model Opus 5.5/ }))

    fireEvent.click(screen.getByRole('radio', { name: 'Sonnet 5.5' }))
    await waitFor(() => expect(setOption).toHaveBeenCalledWith('model', 'sonnet-5-5'))

    const slider = screen.getByRole('slider')
    expect(slider).toHaveAttribute('aria-valuenow', '1')
    fireEvent.keyDown(slider, { key: 'ArrowRight' })
    await waitFor(() => expect(setOption).toHaveBeenCalledWith('effort', 'high'))

    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(setOption).toHaveBeenCalledWith('fastMode', true))
  })

  it('cannot be opened while the agent is working', () => {
    setup(true)
    expect(screen.getByRole('button', { name: /Model Opus 5.5/ })).toBeDisabled()
  })
})

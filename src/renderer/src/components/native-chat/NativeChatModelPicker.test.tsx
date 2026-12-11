// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

function modelRadios(): string[] {
  return within(screen.getByRole('radiogroup', { name: 'Model' }))
    .getAllByRole('radio')
    .map((radio) => radio.textContent ?? '')
}

function setup(isWorking = false, effortKnown = true) {
  const setOption = vi.fn().mockResolvedValue({ snapshot })
  const surface = {
    getSnapshot: () => snapshot,
    setOption,
    invokeAction: vi.fn(),
    subscribe: vi.fn(() => vi.fn())
  }
  const layout = modelPickerLayout(
    effortKnown
      ? snapshot
      : snapshot.map((d) => (d.id === 'effort' ? { ...d, valueSource: 'unknown' as const } : d))
  )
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
    expect(modelRadios()).toEqual(['Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5', 'Opus 4.8'])
    const current = screen.getByRole('radio', { name: 'Opus 5.5' })
    expect(current).toHaveAttribute('aria-checked', 'true')
    // Why: the current model carries a visible check, not only an aria state.
    expect(current.querySelector('svg')).not.toBeNull()
    expect(screen.getByRole('radio', { name: 'Sonnet 5.5' }).querySelector('svg')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /More models \(2\)/ }))
    expect(screen.getByRole('radio', { name: 'Haiku 4.5' })).toBeInTheDocument()
  })

  it('searches across every model, including the folded ones', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: /Model Opus 5.5/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Search models' }), {
      target: { value: 'haiku' }
    })
    expect(modelRadios()).toEqual(['Haiku 5.5', 'Haiku 4.5'])
    expect(screen.queryByRole('radiogroup', { name: 'Effort' })).toBeNull()

    fireEvent.change(screen.getByRole('textbox', { name: 'Search models' }), {
      target: { value: 'zzz' }
    })
    expect(screen.getByText('No models match')).toBeInTheDocument()
  })

  it('applies a picked model and an effort level through the surface', async () => {
    const { setOption } = setup()
    fireEvent.click(screen.getByRole('button', { name: /Model Opus 5.5/ }))

    fireEvent.click(screen.getByRole('radio', { name: 'Sonnet 5.5' }))
    await waitFor(() => expect(setOption).toHaveBeenCalledWith('model', 'sonnet-5-5'))

    const effort = within(screen.getByRole('radiogroup', { name: 'Effort' }))
    expect(effort.getByRole('radio', { name: 'Medium' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(effort.getByRole('radio', { name: 'High' }))
    await waitFor(() => expect(setOption).toHaveBeenCalledWith('effort', 'high'))
    // Why: fast mode stays in the options pill beside the picker, not inside it.
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('selects no effort level Orca has not seen, and labels the trigger with the model only', () => {
    setup(false, false)
    const trigger = screen.getByRole('button', { name: 'Model Opus 5.5' })
    fireEvent.click(trigger)
    const effort = within(screen.getByRole('radiogroup', { name: 'Effort' }))
    expect(
      effort.getAllByRole('radio').filter((radio) => radio.getAttribute('aria-checked') === 'true')
    ).toHaveLength(0)
  })

  it('marks a sent, unconfirmed change with a spinner, not a sentence', () => {
    const setOption = vi.fn()
    const dispatched = snapshot.map((d) =>
      d.id === 'model' ? { ...d, valueSource: 'dispatched' as const } : d
    )
    render(
      <NativeChatModelPicker
        surface={{
          getSnapshot: () => dispatched,
          setOption,
          invokeAction: vi.fn(),
          subscribe: vi.fn()
        }}
        layout={modelPickerLayout(dispatched)!}
        isWorking={false}
      />
    )
    const trigger = screen.getByRole('button', { name: /Model Opus 5.5/ })
    expect(trigger.querySelector('.animate-spin')).not.toBeNull()
    expect(screen.queryByText(/not confirmed/)).toBeNull()
  })

  it('cannot be opened while the agent is working', () => {
    setup(true)
    expect(screen.getByRole('button', { name: /Model Opus 5.5/ })).toBeDisabled()
  })
})

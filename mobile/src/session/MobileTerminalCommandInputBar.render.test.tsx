import { act, createElement, createRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TextInput } from 'react-native'

// Why: lucide's circular ESM re-exports do not load under Vite's runner; icons are not under test.
vi.mock('lucide-react-native', async () => {
  const { createElement: h } = await import('react')
  const Icon = () => h('span')
  return new Proxy(
    {},
    {
      get: (_target, name) => (typeof name === 'string' && name !== 'then' ? Icon : undefined),
      has: (_target, name) => typeof name === 'string' && name !== 'then'
    }
  )
})

import { MobileTerminalCommandInputBar } from './MobileTerminalCommandInputBar'

// Spoken in three breaths, the way the owner dictates a long message to the lead.
const DICTATED_PHRASES = [
  'Quiero que revises el ticket de la app móvil y que el informe final debe incluir el',
  ' detalle de cada mensaje que escribo y se corta antes de tiempo,',
  ' y que mas podemos mejorar con lo de la voz en el teléfono.'
]

type BarState = { canSend: boolean; canCompose: boolean }

describe('MobileTerminalCommandInputBar', () => {
  let container: HTMLDivElement
  let root: Root
  let onSend: ReturnType<typeof vi.fn>
  let setBarState: (next: BarState) => void

  function Harness() {
    const [value, setValue] = useState('')
    const [state, setState] = useState<BarState>({ canSend: true, canCompose: true })
    setBarState = setState
    return createElement(
      MobileTerminalCommandInputBar,
      {
        inputRef: createRef<TextInput>(),
        value,
        onChangeText: setValue,
        canCompose: state.canCompose,
        canSend: state.canSend,
        autocompleteEnabled: false,
        onSend
      },
      null
    )
  }

  function field(): HTMLInputElement {
    const input = container.querySelector('input')
    if (!input) {
      throw new Error('command field not rendered')
    }
    return input
  }

  function typeText(text: string): void {
    const input = field()
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    act(() => {
      setValue?.call(input, input.value + text)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }

  // The web stand-in for the OS keyboard's Return/Send key, or a dictated new line.
  function pressReturn(): void {
    act(() => {
      field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
  }

  beforeEach(() => {
    onSend = vi.fn()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root.render(createElement(Harness)))
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('never sends a long dictated draft from the keyboard, even when a Return lands between pauses', () => {
    for (const phrase of DICTATED_PHRASES) {
      typeText(phrase)
      pressReturn()
    }

    expect(onSend).not.toHaveBeenCalled()
    expect(field().value).toBe(DICTATED_PHRASES.join(''))
  })

  it('keeps the draft unsent when the agent state change re-renders the gate', () => {
    typeText(DICTATED_PHRASES[0])
    act(() => setBarState({ canSend: false, canCompose: true }))
    act(() => setBarState({ canSend: true, canCompose: true }))

    expect(onSend).not.toHaveBeenCalled()
    expect(field().value).toBe(DICTATED_PHRASES[0])
  })

  it('sends only from the send button', () => {
    typeText(DICTATED_PHRASES[0])
    const sendButton = container.querySelector('[aria-label="Send command"]')
    act(() => {
      sendButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })

    expect(onSend).toHaveBeenCalledTimes(1)
  })

  it('keeps the field editable offline while the send button stays connection-gated', () => {
    act(() => setBarState({ canSend: false, canCompose: true }))
    typeText(DICTATED_PHRASES[0])
    const sendButton = container.querySelector('[aria-label="Send command"]')
    act(() => {
      sendButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })

    expect(field().readOnly).toBe(false)
    expect(field().value).toBe(DICTATED_PHRASES[0])
    expect(sendButton?.getAttribute('aria-disabled')).toBe('true')
    expect(onSend).not.toHaveBeenCalled()
  })
})

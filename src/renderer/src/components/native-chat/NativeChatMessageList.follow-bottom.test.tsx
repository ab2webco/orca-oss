// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'

import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NativeChatMessage } from '../../../../shared/native-chat-types'
import type { NativeChatLiveSession } from './use-native-chat-live-session'
import { NativeChatMessageList } from './NativeChatMessageList'

let contentHeight = 1000
let resizeCallbacks: ResizeObserverCallback[] = []

beforeEach(() => {
  contentHeight = 1000
  resizeCallbacks = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: ResizeObserverCallback) {
        resizeCallbacks.push(callback)
      }
      observe(): void {}
      disconnect(): void {}
      unobserve(): void {}
    }
  )
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
    configurable: true,
    get: () => contentHeight
  })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 400
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollHeight')
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight')
})

function relay(id: string): NativeChatMessage {
  return {
    id,
    role: 'user',
    blocks: [
      { type: 'text', text: '<task-notification>\n<status>failed</status>\n</task-notification>' }
    ],
    timestamp: 1,
    source: 'transcript',
    origin: { kind: 'task-notification' }
  }
}

function sessionOf(messages: NativeChatMessage[]): NativeChatLiveSession {
  return {
    messages,
    hasMore: false,
    loadingEarlier: false,
    loadEarlier: () => {},
    readPhase: 'ready'
  } as unknown as NativeChatLiveSession
}

function list(messages: NativeChatMessage[]): React.JSX.Element {
  return (
    <NativeChatMessageList
      session={sessionOf(messages)}
      isWorking={false}
      expandSignal={false}
      fontScale={1}
    />
  )
}

function scroller(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('.overflow-y-auto')
  if (!el) {
    throw new Error('scroll container not found')
  }
  return el
}

describe('NativeChatMessageList follows the bottom (ORCA-1687)', () => {
  it('re-pins when a new row arrives and when a row grows in place while pinned', () => {
    const view = render(list([relay('a')]))
    const el = scroller(view.container)
    expect(el.scrollTop).toBe(contentHeight)

    contentHeight = 1300
    view.rerender(list([relay('a'), relay('b')]))
    expect(el.scrollTop).toBe(1300)

    contentHeight = 1700
    act(() => resizeCallbacks.forEach((callback) => callback([], {} as ResizeObserver)))
    expect(el.scrollTop).toBe(1700)
  })

  it('leaves a reader who scrolled up where they are while content grows', () => {
    const view = render(list([relay('a')]))
    const el = scroller(view.container)
    el.scrollTop = 100
    fireEvent.scroll(el)

    contentHeight = 1500
    view.rerender(list([relay('a'), relay('b')]))
    act(() => resizeCallbacks.forEach((callback) => callback([], {} as ResizeObserver)))
    expect(el.scrollTop).toBe(100)
  })
})

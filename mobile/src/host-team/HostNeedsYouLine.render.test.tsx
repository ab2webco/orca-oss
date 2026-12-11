import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

import { button } from '../team-drawer/team-sheet-render-fixtures'
import type { SupportedUiLocale } from '../../../src/shared/ui-locale'
import { HostNeedsYouLine } from './HostNeedsYouLine'

describe('HostNeedsYouLine', () => {
  let container: HTMLDivElement
  let root: Root
  const onOpen = vi.fn()

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    onOpen.mockClear()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  const show = (count: number, locale: SupportedUiLocale = 'en') =>
    act(() => root.render(<HostNeedsYouLine count={count} locale={locale} onOpen={onOpen} />))

  it('says in one line how many need you and opens the Inbox, the questions’ one home', () => {
    show(3)

    expect(container.textContent).toBe('3 need you')
    act(() => button('3 need you').click())
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it("says it in the host's language", () => {
    show(3, 'es')

    expect(container.textContent).toBe('3 te necesitan')
  })

  it('draws nothing while nothing waits on you', () => {
    show(0)

    expect(container.textContent).toBe('')
  })
})

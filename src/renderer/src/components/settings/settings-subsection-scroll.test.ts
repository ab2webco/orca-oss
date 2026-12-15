// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getSettingsScrollTarget,
  scrollSubsectionIntoView,
  scrollSubsectionIntoViewTwice
} from './settings-subsection-scroll'

function pane(target: string): HTMLElement {
  const container = document.createElement('div')
  container.innerHTML = target
  document.body.appendChild(container)
  return container
}

describe('scrollSubsectionIntoView', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('finds a target by its section attribute or its id', () => {
    const container = pane('<div data-settings-section="a"></div><div id="b"></div>')

    expect(getSettingsScrollTarget('a', container)?.dataset.settingsSection).toBe('a')
    expect(getSettingsScrollTarget('b', container)?.id).toBe('b')
  })

  // ORCA-1182: the Status colors deep link moves keyboard focus to the section it lands on.
  it('moves focus to a target that asks for it', () => {
    const container = pane('<div id="colors" tabindex="-1" data-settings-focus-on-open></div>')

    scrollSubsectionIntoView('colors', container)

    expect(document.activeElement?.id).toBe('colors')
  })

  it('leaves focus where it was for any other target', () => {
    const container = pane('<input id="search" /><div id="row" tabindex="-1"></div>')
    const search = container.querySelector<HTMLInputElement>('#search')
    search?.focus()

    scrollSubsectionIntoView('row', container)

    expect(document.activeElement).toBe(search)
  })
})

/** A pane that scrolls like a real one: 5000 px of content in a 900 px viewport. */
function scrollingPane(): { container: HTMLElement; scrollTo: ReturnType<typeof vi.fn> } {
  const container = pane('<div style="height: 4000px"></div><div id="row"></div>')
  let top = 0
  Object.defineProperty(container, 'scrollTop', {
    get: () => top,
    set: (value: number) => {
      top = value
    }
  })
  Object.defineProperty(container, 'scrollHeight', { value: 5000 })
  Object.defineProperty(container, 'clientHeight', { value: 900 })
  container.getBoundingClientRect = () => new DOMRect(0, 0, 800, 900)
  container.querySelector<HTMLElement>('#row')!.getBoundingClientRect = () =>
    new DOMRect(0, 2000 - top, 800, 40)
  const scrollTo = vi.fn((options: ScrollToOptions) => {
    top = options.top ?? top
  })
  container.scrollTo = scrollTo as unknown as HTMLElement['scrollTo']
  return { container, scrollTo }
}

describe('scrollSubsectionIntoViewTwice', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  function holdFrame(): () => void {
    let frame: FrameRequestCallback | null = null
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frame = callback
      return 3
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    return () => frame?.(0)
  }

  it('scrolls again next frame while nothing else moved the pane', () => {
    const runFrame = holdFrame()
    const { container, scrollTo } = scrollingPane()
    const frameRef = { current: null as number | null }

    scrollSubsectionIntoViewTwice('row', () => container, frameRef)
    expect(frameRef.current).toBe(3)
    runFrame()

    expect(scrollTo).toHaveBeenCalledTimes(2)
    expect(container.scrollTop).toBe(1984)
    expect(frameRef.current).toBeNull()
  })

  // ORCA-1528: a late frame moved the row someone had already scrolled to by 2057 px.
  it('leaves the pane where a scroll put it before the next frame', () => {
    const runFrame = holdFrame()
    const { container, scrollTo } = scrollingPane()

    scrollSubsectionIntoViewTwice('row', () => container, { current: null })
    container.scrollTop = 3500
    runFrame()

    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(container.scrollTop).toBe(3500)
  })
})

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildGuestOverlayScript } from './grab-guest-script'

// Runs the real arm and awaitClick scripts in a DOM, the way executeJavaScript runs them in a guest.
const runGuestScript = (script: string): unknown => (0, eval)(script)

// Why: a lost pick leaves awaitClick pending forever; fail in a second instead of at the test timeout.
function settledWithin<T>(pending: unknown, ms = 1_000): Promise<T> {
  return Promise.race([
    pending as Promise<T>,
    new Promise<T>((_resolve, reject) =>
      setTimeout(() => reject(new Error(`awaitClick still pending after ${ms} ms`)), ms)
    )
  ])
}

type GrabWindow = Window & { __orcaGrab?: { host: HTMLElement } }

function grabHost(): HTMLElement {
  const grab = (window as GrabWindow).__orcaGrab
  if (!grab) {
    throw new Error('grab not armed')
  }
  return grab.host
}

function hoverHeadline(headline: HTMLElement): void {
  vi.spyOn(document, 'elementFromPoint').mockReturnValue(headline)
  grabHost().dispatchEvent(new MouseEvent('mousemove', { clientX: 10, clientY: 10, bubbles: true }))
}

// Why: happy-dom does not hit-test, so route a click the way Chromium would: to the overlay unless it lets pointer events through.
function clickWhereHovered(underneath: HTMLElement, type: 'click' | 'contextmenu' = 'click'): void {
  const host = grabHost()
  const target = host.style.pointerEvents === 'none' ? underneath : host
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }))
}

async function stillPending(pending: unknown): Promise<boolean> {
  let settled = false
  void (pending as Promise<unknown>).then(
    () => (settled = true),
    () => (settled = true)
  )
  await Promise.resolve()
  await Promise.resolve()
  return !settled
}

describe('a pick between arm and awaitClick', () => {
  let headline: HTMLElement

  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0)
      return 0
    })
    document.body.innerHTML = '<main><h1 id="headline">Read your feed, even offline</h1></main>'
    headline = document.getElementById('headline') as HTMLElement
    expect(runGuestScript(buildGuestOverlayScript('arm'))).toBe(true)
  })

  afterEach(() => {
    runGuestScript(buildGuestOverlayScript('teardown'))
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('resolves awaitClick with the element clicked before it was installed', async () => {
    hoverHeadline(headline)
    // Why: the renderer starts awaitClick only after arm's reply round-trips; a click can land first.
    const pageClick = vi.fn()
    document.addEventListener('click', pageClick)
    grabHost().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    document.removeEventListener('click', pageClick)

    const payload = await settledWithin<{ target: { tagName: string } }>(
      runGuestScript(buildGuestOverlayScript('awaitClick'))
    )

    expect(payload.target.tagName.toLowerCase()).toBe('h1')
    expect(pageClick).not.toHaveBeenCalled()
  })

  it('keeps a right-click made before awaitClick as a context-menu pick', async () => {
    hoverHeadline(headline)
    grabHost().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))

    const result = await settledWithin<{
      __orcaContextMenu?: boolean
      payload?: { target: { tagName: string } }
    }>(runGuestScript(buildGuestOverlayScript('awaitClick')))

    expect(result.__orcaContextMenu).toBe(true)
    expect(result.payload?.target.tagName.toLowerCase()).toBe('h1')
  })

  it('keeps swallowing clicks after an early pick until awaitClick takes it', async () => {
    hoverHeadline(headline)
    const headlineClick = vi.fn()
    headline.addEventListener('click', headlineClick)
    clickWhereHovered(headline)
    // Why: a second click in the arm-to-awaitClick gap must not trigger the link or button under the cursor.
    clickWhereHovered(headline)
    headline.removeEventListener('click', headlineClick)

    expect(headlineClick).not.toHaveBeenCalled()
    expect(grabHost().style.pointerEvents).toBe('all')
    const payload = await settledWithin<{ target: { tagName: string } }>(
      runGuestScript(buildGuestOverlayScript('awaitClick'))
    )
    expect(payload.target.tagName.toLowerCase()).toBe('h1')
  })

  it('uses an early pick once: the next awaitClick waits for its own click', async () => {
    hoverHeadline(headline)
    clickWhereHovered(headline)
    await settledWithin(runGuestScript(buildGuestOverlayScript('awaitClick')))

    expect(await stillPending(runGuestScript(buildGuestOverlayScript('awaitClick')))).toBe(true)
  })

  it('still resolves a click made after awaitClick, once', async () => {
    hoverHeadline(headline)
    const pending = runGuestScript(buildGuestOverlayScript('awaitClick')) as Promise<{
      target: { tagName: string }
    }>
    grabHost().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))

    expect(
      (await settledWithin<{ target: { tagName: string } }>(pending)).target.tagName.toLowerCase()
    ).toBe('h1')
    // Why: the next op must wait for its own click, not replay one the first op already took.
    expect(await stillPending(runGuestScript(buildGuestOverlayScript('awaitClick')))).toBe(true)
  })
})

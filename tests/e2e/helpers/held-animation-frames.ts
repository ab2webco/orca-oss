import type { Page } from '@stablyai/playwright-test'

type HeldFrameWindow = Window & { __orcaReleaseHeldFrames?: () => number }

/**
 * Queues the page's animation frames until `releaseHeldFrames`, so a spec can land a deferred
 * frame at the exact step where the never-shown CI window, which draws about once a second,
 * sometimes lands it (ORCA-1528). Playwright's own actionability frames run in another world.
 */
export async function holdAnimationFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const held: { id: number; callback: FrameRequestCallback }[] = []
    const realRequest = window.requestAnimationFrame.bind(window)
    const realCancel = window.cancelAnimationFrame.bind(window)
    let nextId = 1_000_000_000
    ;(window as HeldFrameWindow).__orcaReleaseHeldFrames = () => {
      window.requestAnimationFrame = realRequest
      window.cancelAnimationFrame = realCancel
      const due = held.splice(0)
      for (const frame of due) {
        frame.callback(performance.now())
      }
      return due.length
    }
    window.requestAnimationFrame = (callback) => {
      nextId += 1
      held.push({ id: nextId, callback })
      return nextId
    }
    window.cancelAnimationFrame = (id) => {
      const index = held.findIndex((frame) => frame.id === id)
      if (index !== -1) {
        held.splice(index, 1)
        return
      }
      realCancel(id)
    }
  })
}

/** Runs every held frame in request order and restores the real scheduler; returns how many ran. */
export function releaseHeldFrames(page: Page): Promise<number> {
  return page.evaluate(() => (window as HeldFrameWindow).__orcaReleaseHeldFrames?.() ?? 0)
}

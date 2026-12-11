import { describe, expect, it, vi } from 'vitest'
import { createRuntimeGraphPublished } from './runtime-graph-published'

describe('createRuntimeGraphPublished', () => {
  it('tells listeners once, when the host first acknowledges this window’s panes', () => {
    const published = createRuntimeGraphPublished()
    const listener = vi.fn()
    published.on(listener)

    published.note()
    published.note()

    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('stops telling a listener that unsubscribed', () => {
    const published = createRuntimeGraphPublished()
    const listener = vi.fn()
    const stop = published.on(listener)

    stop()
    published.note()

    expect(listener).not.toHaveBeenCalled()
  })
})

import { describe, expect, it } from 'vitest'
import { PLUGIN_ICON_SVG_MAX_BYTES, isPlausiblePluginIconSvg } from './plugin-icon-theme-artifact'

const timed = (svg: string): { ok: boolean; ms: number } => {
  const start = performance.now()
  const ok = isPlausiblePluginIconSvg(svg)
  return { ok, ms: performance.now() - start }
}

describe('isPlausiblePluginIconSvg', () => {
  it('accepts an SVG after an XML declaration and leading comments, and refuses a DOCTYPE', () => {
    expect(isPlausiblePluginIconSvg('<svg viewBox="0 0 1 1"/>')).toBe(true)
    expect(
      isPlausiblePluginIconSvg('<?xml version="1.0"?>\n<!-- a -->\n<!--b--><svg>\n</svg>')
    ).toBe(true)
    expect(isPlausiblePluginIconSvg('<!-- unclosed <svg></svg>')).toBe(false)
    expect(isPlausiblePluginIconSvg('<div><svg/></div>')).toBe(false)
    expect(isPlausiblePluginIconSvg('<svg><!DOCTYPE x></svg>')).toBe(false)
    expect(isPlausiblePluginIconSvg('<svgfoo/>')).toBe(false)
  })

  it('answers at once on repeated comments that hung the old check for minutes', () => {
    // 704 chars took upstream's regex 111 s; the cap below is the largest SVG it may be handed.
    const crafted = `<!--${'--><!--'.repeat(100)}`
    const capped = `<!--${'--><!--'.repeat((PLUGIN_ICON_SVG_MAX_BYTES - 4) / 7)}`.slice(
      0,
      PLUGIN_ICON_SVG_MAX_BYTES
    )

    expect(crafted).toHaveLength(704)
    expect(timed(crafted)).toEqual({ ok: false, ms: expect.any(Number) })
    expect(timed(crafted).ms).toBeLessThan(50)
    expect(timed(capped).ok).toBe(false)
    expect(timed(capped).ms).toBeLessThan(50)
  })
})

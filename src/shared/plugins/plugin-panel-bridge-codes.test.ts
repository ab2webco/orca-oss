import { describe, expect, it } from 'vitest'
import { pluginFacingPanelErrorCode, rendererPanelActionOutcome } from './plugin-panel-bridge'

describe('panel refusal code names', () => {
  it('names a refusal panel_forbidden for plugins, whichever name the host used', () => {
    expect(pluginFacingPanelErrorCode('not_permitted')).toBe('panel_forbidden')
    expect(pluginFacingPanelErrorCode('panel_forbidden')).toBe('panel_forbidden')
    expect(pluginFacingPanelErrorCode('rate_limited')).toBe('rate_limited')
  })

  it("gives the renderer upstream's not_permitted and leaves every other outcome alone", () => {
    expect(
      rendererPanelActionOutcome({ ok: false, code: 'panel_forbidden', error: 'not for panels' })
    ).toEqual({ ok: false, code: 'not_permitted', error: 'not for panels' })
    const denied = { ok: false as const, code: 'capability_denied' as const, error: 'no' }
    expect(rendererPanelActionOutcome(denied)).toBe(denied)
    const done = { ok: true as const, value: { n: 1 } }
    expect(rendererPanelActionOutcome(done)).toBe(done)
  })
})

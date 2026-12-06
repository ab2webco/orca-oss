import { describe, expect, it } from 'vitest'
import {
  resolveAppearanceAccordionDeepLink,
  USAGE_PERCENTAGE_DISPLAY_SETTING_ID
} from './appearance-usage-percentage-search'
import { STATUS_COLORS_SETTING_ID } from './status-colors-setting-target'

describe('resolveAppearanceAccordionDeepLink', () => {
  it('maps the usage percentage row to the Window accordion', () => {
    expect(resolveAppearanceAccordionDeepLink(USAGE_PERCENTAGE_DISPLAY_SETTING_ID)).toBe('window')
  })

  // ORCA-1182: a collapsed Interface would leave the Status colors deep link nothing to land on.
  it('maps the status colors section to the Interface accordion', () => {
    expect(resolveAppearanceAccordionDeepLink(STATUS_COLORS_SETTING_ID)).toBe('interface')
  })

  it('returns null for unknown or missing section ids', () => {
    expect(resolveAppearanceAccordionDeepLink(undefined)).toBeNull()
    expect(resolveAppearanceAccordionDeepLink('something-else')).toBeNull()
  })
})

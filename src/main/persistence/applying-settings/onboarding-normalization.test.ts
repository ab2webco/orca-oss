import { describe, expect, it } from 'vitest'
import { normalizeNotificationSettings } from './onboarding-normalization'

describe('normalizeNotificationSettings sound id', () => {
  it("keeps upstream's None, so a silenced sound stays silent after a restart", () => {
    expect(normalizeNotificationSettings({ customSoundId: 'none' }).customSoundId).toBe('none')
  })

  it('still maps an unknown id with no custom path to the default', () => {
    expect(normalizeNotificationSettings({ customSoundId: 'whistle' }).customSoundId).toBe(
      normalizeNotificationSettings({}).customSoundId
    )
  })
})

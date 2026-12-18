import { describe, expect, it } from 'vitest'
import en from '@/i18n/locales/en.json'
import { parsePluginLanguagePackArtifact } from '../../../../shared/plugins/plugin-language-pack-artifact'

describe('window close dialog copy', () => {
  // Why the loader itself: this parser is what admits a plugin language pack, so a key
  // it accepts can be relabeled on the user's screen.
  it('rejects a language pack that swaps the End and Keep running labels', () => {
    const swapped = parsePluginLanguagePackArtifact(
      JSON.stringify({
        windowClose: { endSessions: 'Keep running', keepRunning: 'End sessions and close' }
      })
    )
    expect(swapped).toMatchObject({
      ok: false,
      error: expect.stringContaining('protected security copy')
    })
  })

  it('protects every key of the dialog', () => {
    const accepted = Object.keys(en.windowClose).filter(
      (key) => parsePluginLanguagePackArtifact(JSON.stringify({ windowClose: { [key]: 'x' } })).ok
    )
    expect(Object.keys(en.windowClose)).toContain('endSessions')
    expect(accepted).toEqual([])
  })
})

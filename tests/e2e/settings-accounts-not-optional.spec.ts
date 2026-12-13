/**
 * ORCA-1732: Settings > AI Provider Accounts shows no 'Optional' badge or wording; captured in
 * Spanish, light and dark, with the settings navigation in view.
 */

import { expect, test } from './helpers/orca-app'
import { writeSettings } from './helpers/settings-write'

test('AI Provider Accounts reads as required in Spanish settings', async ({
  orcaPage
}, testInfo) => {
  await orcaPage.setViewportSize({ width: 1440, height: 900 })
  await writeSettings(orcaPage, { uiLanguage: 'es', theme: 'light' })
  await orcaPage.evaluate(() => {
    const state = window.__store?.getState()
    if (!state) {
      throw new Error('store unavailable')
    }
    state.openSettingsTarget({ pane: 'accounts', repoId: null })
    state.openSettingsPage()
  })

  await expect(
    orcaPage.getByRole('heading', { name: 'Cuentas de proveedores de IA' }).first()
  ).toBeVisible({
    timeout: 15_000
  })
  await expect(
    orcaPage.getByText(
      'Las cuentas de proveedores entre las que cambia Orca Lab, y el uso de cada una.'
    )
  ).toBeVisible()
  await expect(orcaPage.getByText('Opcional', { exact: true })).toHaveCount(0)
  await expect(orcaPage.getByText(/^Opcional\./)).toHaveCount(0)

  for (const theme of ['light', 'dark'] as const) {
    await writeSettings(orcaPage, { theme })
    await orcaPage.waitForTimeout(400)
    await orcaPage.screenshot({ path: testInfo.outputPath(`settings-accounts-es-${theme}.png`) })
  }
  await writeSettings(orcaPage, { uiLanguage: 'en', theme: 'light' })
})

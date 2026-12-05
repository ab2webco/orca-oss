import type { ElectronApplication } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'

// ORCA-1278: the E2E build has no relay, so Pair a phone must select and pair over LAN.

type PairingRequest = { address?: string; connectionMode?: string }

async function stubPairingBackend(electronApp: ElectronApplication): Promise<void> {
  const { default: QRCode } = await import('qrcode')
  const pairingUrl = 'orca://pair?code=E2E1278'
  const qrDataUrl = await QRCode.toDataURL(pairingUrl, { margin: 2, width: 256 })
  await electronApp.evaluate(
    ({ ipcMain }, fixture) => {
      const requests: PairingRequest[] = []
      ;(globalThis as { __orca1278PairingRequests?: PairingRequest[] }).__orca1278PairingRequests =
        requests
      ipcMain.removeHandler('mobile:listNetworkInterfaces')
      ipcMain.handle('mobile:listNetworkInterfaces', async () => ({
        interfaces: [{ name: 'en0', address: '192.168.10.105' }]
      }))
      ipcMain.removeHandler('mobile:listDevices')
      ipcMain.handle('mobile:listDevices', async () => ({ devices: [] }))
      ipcMain.removeHandler('mobile:getPairingQR')
      ipcMain.handle('mobile:getPairingQR', async (_event, args?: PairingRequest) => {
        requests.push({ ...args })
        return {
          available: true,
          qrDataUrl: fixture.qrDataUrl,
          pairingUrl: fixture.pairingUrl,
          endpoint: 'ws://192.168.10.105:6768',
          deviceId: 'e2e-device',
          connectionMode: 'local-only'
        }
      })
    },
    { pairingUrl, qrDataUrl }
  )
}

test('with no relay in the build, Pair a phone selects and pairs over LAN', async ({
  orcaPage,
  electronApp
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  await stubPairingBackend(electronApp)
  // The default path is Relay; this build cannot serve it.
  await writeSettings(orcaPage, { mobilePairingConnectionMode: 'automatic' })
  const auth = await orcaPage.evaluate(async () => {
    const state = window.__store!.getState()
    await state.fetchOrcaProfileAuthStatus()
    state.setSettingsSearchQuery('')
    state.openSettingsTarget({ pane: 'mobile', repoId: null } as Parameters<
      typeof state.openSettingsTarget
    >[0])
    state.openSettingsPage()
    const status = window.__store!.getState().orcaProfileAuthStatus
    return { configured: status?.configured, state: status?.state }
  })
  expect(auth).toEqual({ configured: false, state: 'unconfigured' })

  const group = orcaPage.getByRole('radiogroup', { name: 'How the phone reaches this computer' })
  await expect(group).toBeVisible({ timeout: 15_000 })
  const relay = group.getByRole('radio', { name: /Orca Relay/i })
  const lan = group.getByRole('radio', { name: /^LAN\b/i })
  await expect(relay).toHaveAttribute('aria-checked', 'false')
  await expect(relay).toHaveAttribute('aria-disabled', 'true')
  await expect(lan).toHaveAttribute('aria-checked', 'true')

  for (const theme of ['light', 'dark'] as const) {
    await writeSettings(orcaPage, { theme })
    await expect
      .poll(() => orcaPage.evaluate(() => document.documentElement.classList.contains('dark')))
      .toBe(theme === 'dark')
    await group.scrollIntoViewIfNeeded()
    await group.screenshot({ path: testInfo.outputPath(`pairing-options-${theme}.png`) })
  }

  await orcaPage.getByRole('button', { name: 'Generate QR code' }).click()
  await expect(orcaPage.locator('img[src^="data:image/png"]').first()).toBeVisible({
    timeout: 15_000
  })
  const requests = await electronApp.evaluate(
    () =>
      (globalThis as { __orca1278PairingRequests?: PairingRequest[] }).__orca1278PairingRequests ??
      []
  )
  expect(requests.map((request) => request.connectionMode)).toEqual(['local-only'])
  // The fallback is not a choice: the saved Relay preference stays for a build with a relay.
  const saved = await orcaPage.evaluate(
    () => window.__store!.getState().settings?.mobilePairingConnectionMode
  )
  expect(saved).toBe('automatic')
})

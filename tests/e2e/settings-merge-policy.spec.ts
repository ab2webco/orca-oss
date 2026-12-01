/**
 * Invariant: project Settings' Merge policy block shows orca.yaml's mergePolicy with its source,
 * fits from the narrowest width to the widest, and a pick there rewrites only that key on disk.
 * Needs E2E: orca.yaml is read from and written to disk, and wrapping only exists with real layout.
 */

import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'

// Why these: 320 is the narrowest Orca draws, 1200 the default window, 1440 past Settings' max width.
const WIDTHS = [320, 1200, 1440] as const
// Why: the capture matrix outruns the CI test budget; ORCA_CAPTURE_EVIDENCE=1 runs it locally.
const CAPTURE_EVIDENCE = process.env.ORCA_CAPTURE_EVIDENCE === '1'

const ORCA_YAML = [
  '# Team rules; Settings keeps this line',
  'orchestratorGame:',
  '  orchestrator:',
  '    cap: 4 # two per host',
  '    mergePolicy:',
  '      approver: lead',
  '      ownerWaits: over-lines',
  '      overLines: 400 # repo rule',
  ''
].join('\n')

/** The main window floors at 600px, so phone widths need the floor lifted first. */
async function setWindowWidth(app: ElectronApplication, page: Page, width: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => {
    const window_ = BrowserWindow.getAllWindows()[0]
    window_?.setMinimumSize(320, 400)
    window_?.setSize(size, 900)
  }, width)
  await expect.poll(async () => page.evaluate(() => window.innerWidth)).toBe(width)
}

// Why: the seeded repo is shared by the worker; this test's orca.yaml must not reach the next test.
test.afterEach(({ testRepoPath }) => {
  rmSync(path.join(testRepoPath, 'orca.yaml'), { force: true })
})

test('Settings > Merge policy fits every width and writes orca.yaml', async ({
  electronApp,
  orcaPage,
  testRepoPath
}, testInfo) => {
  test.setTimeout(CAPTURE_EVIDENCE ? 300_000 : 120_000)
  await waitForSessionReady(orcaPage)
  await orcaPage.evaluate(() => window.api.ui.set({ starNagCompleted: true }))
  const repoId = await orcaPage.evaluate(() => window.__store!.getState().repos[0]?.id ?? null)
  expect(repoId, 'the fixture seeds a repo').not.toBeNull()
  const orcaYaml = path.join(testRepoPath, 'orca.yaml')
  writeFileSync(orcaYaml, ORCA_YAML)
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  await orcaPage.evaluate((id) => {
    const store = window.__store!.getState()
    store.openSettingsTarget({ pane: 'repo', repoId: id, sectionId: `repo-${id}-game` })
    store.openSettingsPage()
  }, repoId!)
  const block = orcaPage.locator('[data-slot="game-merge-policy-settings"]')
  await block.scrollIntoViewIfNeeded({ timeout: 15_000 })
  const source = block.locator('[data-slot="game-row-source"]')
  await expect(source).toHaveText(
    'The lead approves; PRs over 400 lines wait for you · from orca.yaml'
  )

  for (const language of ['en', 'es'] as const) {
    await writeSettings(orcaPage, { uiLanguage: language, theme: 'dark' })
    for (const width of WIDTHS) {
      await setWindowWidth(electronApp, orcaPage, width)
      await block.scrollIntoViewIfNeeded()
      const where = `${width}px ${language}`
      const fit = await block.evaluate((node) => {
        const box = node.getBoundingClientRect()
        const parts = [
          ...node.querySelectorAll('[role="radio"], input, [data-slot="game-row-source"]')
        ]
        return {
          overflow: node.scrollWidth - node.clientWidth,
          outside: parts.filter((part) => {
            const rect = part.getBoundingClientRect()
            return rect.left < box.left - 0.5 || rect.right > box.right + 0.5
          }).length,
          clipped: parts.filter((part) => part.scrollWidth > part.clientWidth + 0.5).length
        }
      })
      expect.soft(fit, `the block's layout at ${where}`).toEqual({
        overflow: 0,
        outside: 0,
        clipped: 0
      })
      if (CAPTURE_EVIDENCE) {
        for (const theme of ['dark', 'light'] as const) {
          await writeSettings(orcaPage, { theme })
          const clip = (await block.boundingBox())!
          await orcaPage.screenshot({
            path: testInfo.outputPath(`merge-policy-${language}-${width}-${theme}.png`),
            clip: { ...clip, x: Math.max(0, clip.x - 8), width: clip.width + 16 }
          })
        }
        await writeSettings(orcaPage, { theme: 'dark' })
      }
    }
  }

  await writeSettings(orcaPage, { uiLanguage: 'en' })
  await setWindowWidth(electronApp, orcaPage, 1200)
  await block.scrollIntoViewIfNeeded()
  const approver = block.getByRole('radiogroup', { name: 'Approves' })
  await approver.getByRole('radio', { name: 'You' }).click()
  await expect
    .poll(() => readFileSync(orcaYaml, 'utf8'))
    .toBe(ORCA_YAML.replace('approver: lead', 'approver: owner'))
  await expect(source).toHaveText('You approve every PR · from orca.yaml')
  await expect(block.getByRole('radiogroup', { name: 'Waits for you' })).toHaveCount(0)

  await approver.getByRole('radio', { name: 'Lead' }).click()
  const limit = block.getByRole('textbox', { name: 'Line limit' })
  await limit.fill('250')
  await limit.press('Enter')
  await expect
    .poll(() => readFileSync(orcaYaml, 'utf8'))
    .toBe(ORCA_YAML.replace('overLines: 400', 'overLines: 250'))
  await expect(source).toHaveText(
    'The lead approves; PRs over 250 lines wait for you · from orca.yaml'
  )
})

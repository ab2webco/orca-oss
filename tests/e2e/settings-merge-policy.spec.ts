/**
 * Invariant: project Settings' Merge policy block shows orca.yaml's mergePolicy with its source,
 * fits from the narrowest width to the widest, and a pick or the Auto review and Independent review
 * of risky PRs switches rewrite only their key on disk.
 * Needs E2E: orca.yaml is read from and written to disk, and wrapping only exists with real layout.
 */

import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'

// Why these: Settings has no resizable column, so the window's minimum, default and a width past
// Settings' max-w-4xl content are the narrowest, default and widest the block can be.
const WIDTHS = [600, 1200, 1440] as const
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

async function setWindowWidth(app: ElectronApplication, page: Page, width: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => {
    BrowserWindow.getAllWindows()[0]?.setSize(size, 900)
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
          ...node.querySelectorAll(
            '[role="radio"], [role="switch"], input, [data-slot="game-row-source"]'
          )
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

  // Why (ORCA-1520): the switch writes the one key game watch --lead reads to start reviewers.
  const autoReview = block.getByRole('switch', { name: 'Auto review' })
  await expect(autoReview).toHaveAttribute('aria-checked', 'false')
  await autoReview.click()
  await expect
    .poll(() => readFileSync(orcaYaml, 'utf8'))
    .toBe(`${ORCA_YAML.replace('overLines: 400', 'overLines: 250')}      autoReview: true\n`)
  await expect(autoReview).toHaveAttribute('aria-checked', 'true')

  // Why (ORCA-1615): opt-in, off until clicked, and saved at the top level, where an older Orca only warns.
  const secondReview = block.getByRole('switch', { name: 'Independent review of risky PRs' })
  await expect(secondReview).toHaveAttribute('aria-checked', 'false')
  await secondReview.click()
  await expect
    .poll(() => readFileSync(orcaYaml, 'utf8'))
    .toBe(
      `${ORCA_YAML.replace('overLines: 400', 'overLines: 250')}      autoReview: true\n  secondReview: true\n`
    )
  await expect(secondReview).toHaveAttribute('aria-checked', 'true')
  if (CAPTURE_EVIDENCE) {
    // Why: the thumb slides after aria-checked flips; a capture before it rests shows the switch off.
    await secondReview.evaluate((node) =>
      Promise.all(node.getAnimations({ subtree: true }).map((one) => one.finished))
    )
    const clip = (await block.boundingBox())!
    await orcaPage.screenshot({
      path: testInfo.outputPath('merge-policy-en-1200-dark-reviews-on.png'),
      clip: { ...clip, x: Math.max(0, clip.x - 8), width: clip.width + 16 }
    })
  }
})

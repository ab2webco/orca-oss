import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from './helpers/orca-app'
import { setTheme, THEMES } from './helpers/settings-window'
import { ensureTerminalVisible, waitForSessionReady } from './helpers/store'
import { getTerminalContent, waitForActivePanePtyId, execInTerminal } from './helpers/terminal'
import { getManagedStatusLineScript } from '../../src/main/claude/statusline-script'

const PAYLOAD = JSON.stringify({
  model: { display_name: 'Opus 5.5' },
  workspace: { current_dir: '/Users/x/projects/orca', project_dir: '/Users/x/projects/orca' },
  context_window: { used_percentage: 42 },
  rate_limits: { five_hour: { used_percentage: 63 }, seven_day: { used_percentage: 31 } }
})
const MARK = '↑ high 08:20'

// ORCA-1692: the Claude status line settings offer the steward item (on by default, previewed with
// its mark), and the managed script prints the mark from a fresh per-pane file and nothing once it
// has expired.
test('the Claude status line settings offer the steward item and preview its mark', async ({
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    state.openSettingsTarget({ pane: 'agents', repoId: null })
    state.openSettingsPage()
  })
  const row = orcaPage.getByRole('switch', { name: 'Steward move' })
  await row.scrollIntoViewIfNeeded()
  await expect(row).toBeChecked()
  const preview = orcaPage.getByLabel('Preview', { exact: true })
  await expect(preview).toContainText('↑ high 08:20')
  const area = row.locator('xpath=ancestor::*[.//*[@aria-label="Preview"]][1]')
  for (const theme of THEMES) {
    await setTheme(orcaPage, theme)
    await area.first().screenshot({ path: testInfo.outputPath(`settings-${theme}.png`) })
  }
  await row.click()
  await expect(preview).not.toContainText('steward')
})

test("a Claude pane's status line prints the steward mark from a fresh file and drops it once expired", async ({
  orcaPage
}, testInfo) => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-steward-pane-'))
  try {
    await waitForSessionReady(orcaPage)
    await ensureTerminalVisible(orcaPage)
    const pty = await waitForActivePanePtyId(orcaPage)
    writeFileSync(join(dir, 'line.sh'), getManagedStatusLineScript('posix'))
    writeFileSync(join(dir, 'payload.json'), PAYLOAD)
    writeFileSync(join(dir, 'orca-claude-statusline-intro-leaf1'), '')
    const file = join(dir, 'orca-claude-statusline-steward-leaf1')
    // Why a script file: nested quotes through the pty would garble the reset that clears scrollback.
    writeFileSync(
      join(dir, 'tick.sh'),
      `printf '\\033c\\033[3J'\necho "$1"\nsh ${join(dir, 'line.sh')} < ${join(dir, 'payload.json')}\necho "tick-done-$1"\n`
    )
    const tick = (label: string) => `sh ${join(dir, 'tick.sh')} ${label}`
    const env = `env TMPDIR=${dir} ORCA_PANE_KEY=t:leaf1 COLUMNS=120`
    for (const theme of THEMES) {
      await setTheme(orcaPage, theme)
      writeFileSync(file, `${Math.floor(Date.now() / 1000) + 600} 12 ${MARK}\n`)
      await execInTerminal(orcaPage, pty, `${env} ${tick(`fresh-${theme}`)}`)
      await expect
        .poll(async () => await getTerminalContent(orcaPage, 3000), { timeout: 15_000 })
        .toContain(MARK)
      await orcaPage.screenshot({ path: testInfo.outputPath(`pane-fresh-${theme}.png`) })
      writeFileSync(file, `${Math.floor(Date.now() / 1000) - 1} 12 ${MARK}\n`)
      await execInTerminal(orcaPage, pty, `${env} ${tick(`expired-${theme}`)}`)
      await expect
        .poll(async () => await getTerminalContent(orcaPage, 3000), { timeout: 15_000 })
        .toContain(`tick-done-expired-${theme}`)
      await expect
        .poll(async () => (await getTerminalContent(orcaPage, 3000)).includes('Opus 5.5'))
        .toBe(true)
      expect(await getTerminalContent(orcaPage, 3000)).not.toContain(MARK)
      await orcaPage.screenshot({ path: testInfo.outputPath(`pane-expired-${theme}.png`) })
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

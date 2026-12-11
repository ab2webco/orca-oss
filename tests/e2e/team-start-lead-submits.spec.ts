/**
 * ORCA-1652, owner bug: Start lead left `/orca-game:lead` typed in Claude's prompt with the slash
 * menu open, never submitted, and the panel kept saying No lead. The stand-in Claude here counts
 * only a first prompt given at launch as submitted; text typed later lands in its slash menu, as
 * the real one did. The left panel must show the lead starting at once.
 */
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import { showTeamView } from './helpers/agent-home'
import { getTerminalContent } from './helpers/terminal'

test.skip(process.platform === 'win32', 'the stand-in claude is a bash script')

function writeFakeAgentTeams(dir: string): string {
  const script = path.join(dir, 'claude-teams')
  writeFileSync(
    script,
    [
      '#!/bin/bash',
      'echo "FAKE_CLAUDE_READY"',
      'for arg in "$@"; do [ "$arg" = "/orca-game:lead" ] && echo "FAKE_CLAUDE_SUBMITTED $arg"; done',
      // Why: typed text with Enter is what the slash menu took, never a submitted prompt.
      'while IFS= read -r line; do echo "FAKE_CLAUDE_SLASH_MENU $line"; done',
      ''
    ].join('\n')
  )
  chmodSync(script, 0o755)
  return script
}

test('Start lead submits the lead command as Claude starts and shows the lead starting at once', async ({
  orcaPage
}, testInfo) => {
  test.setTimeout(180_000)
  const fakeDir = mkdtempSync(path.join(os.tmpdir(), 'orca-start-lead-'))
  try {
    await waitForSessionReady(orcaPage)
    await waitForActiveWorktree(orcaPage)
    await writeSettings(orcaPage, {
      uiLanguage: 'en',
      agentCmdOverrides: { 'claude-agent-teams': writeFakeAgentTeams(fakeDir) }
    })
    const left = await showTeamView(orcaPage)
    const block = left.locator('[data-team-sidebar-no-lead]')
    await expect(block).toBeVisible()
    await block.locator('[data-team-start-lead]').first().click()

    // The left panel says the lead is starting right away, not No lead.
    await expect(left.locator('[data-team-sidebar-lead-starting]')).toBeVisible({ timeout: 2_000 })
    await orcaPage.screenshot({ path: testInfo.outputPath('starting.png') })

    await expect
      .poll(() => getTerminalContent(orcaPage), {
        timeout: 30_000,
        message: 'the lead command reaches Claude as a submitted first prompt'
      })
      .toContain('FAKE_CLAUDE_SUBMITTED /orca-game:lead')
    expect(await getTerminalContent(orcaPage)).not.toContain('FAKE_CLAUDE_SLASH_MENU')
  } finally {
    rmSync(fakeDir, { recursive: true, force: true })
  }
})

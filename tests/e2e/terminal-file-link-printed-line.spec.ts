import path from 'node:path'
import { expect, test } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import {
  getTerminalContent,
  sendToTerminal,
  waitForActivePanePtyId,
  waitForActiveTerminalManager
} from './helpers/terminal'
import {
  clickLink,
  hoverLink,
  locateLink,
  type LinkProbe
} from './helpers/terminal-file-link-probe'
import { nodeTerminalCommand } from './terminal-node-command'
import { waitForPtyShellEcho } from './terminal-pty-readiness'

const LINK_SCAN_CHAR_LIMIT = 12_000

// Bash prints `./script: line 3: …`; the link must open the file at that line, not at the top.
test('opens a bash error link at the line it names', async ({ orcaPage }) => {
  test.setTimeout(180_000)
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await waitForActiveTerminalManager(orcaPage, 30_000)
  const ptyId = await waitForActivePanePtyId(orcaPage)
  await waitForPtyShellEcho(orcaPage, ptyId, 15_000)

  const worktreePath = await orcaPage.evaluate((id) => {
    return (
      Object.values(window.__store?.getState().worktreesByRepo ?? {})
        .flat()
        .find((worktree) => worktree.id === id)?.path ?? ''
    )
  }, worktreeId)
  const filePath = path.join(worktreePath, 'package.json')
  const printedPath = './package.json'
  const errorLine = `${printedPath}: line 3: orca-e2e: command not found`

  // Why: join at run time so only the output row, not the echoed command, holds the error text.
  const script = `console.log([${JSON.stringify(printedPath)}, 'line 3', 'orca-e2e', 'command not found'].join(': '))`
  const command = nodeTerminalCommand(['-e', script])
  await sendToTerminal(orcaPage, ptyId, `${command}\r`)
  await expect
    .poll(() => getTerminalContent(orcaPage, LINK_SCAN_CHAR_LIMIT), { timeout: 15_000 })
    .toContain(errorLine)

  let probe: LinkProbe | null = null
  await expect
    .poll(
      async () => {
        probe = await locateLink(orcaPage, `${printedPath}: line 3`)
        return probe ? hoverLink(orcaPage, probe) : null
      },
      { timeout: 10_000, message: 'bash error path did not become clickable' }
    )
    .toBe(printedPath)
  if (!probe) {
    throw new Error('terminal file link disappeared before activation')
  }
  await clickLink(orcaPage, probe)

  const actionPopover = orcaPage.locator('[data-terminal-link-action-popover]')
  await expect(actionPopover).toBeVisible()
  await actionPopover.getByRole('button', { name: /Open file/i }).click()

  await expect
    .poll(
      () =>
        orcaPage.evaluate((expectedPath) => {
          const probe = window.__monacoEditorE2E
          return probe?.filePath === expectedPath
            ? (probe.snapshot().selection?.positionLineNumber ?? null)
            : null
        }, filePath),
      { timeout: 20_000, message: 'the editor did not open package.json at line 3' }
    )
    .toBe(3)
})

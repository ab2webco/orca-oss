/**
 * ORCA-1687: under the chat composer one row shows machine and folder chips, a context meter and
 * the 5h/7d quota bars; at a narrow width the labels drop to icons and the row never wraps.
 * The pane's own process reports context and quota through its status line, so the spec posts
 * the same request the managed status line script sends, from inside the PTY.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import {
  execInTerminal,
  waitForActivePaneHookDescriptor,
  waitForActivePanePtyId,
  waitForActiveTerminalManager
} from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'

// Why from inside the PTY: only its env carries the hook port, token and pane key of this pane.
const REPORTER = `
const env = process.env
const percent = Number(process.argv[2])
const payload = JSON.stringify({
  model: { id: 'claude-opus-5-5', display_name: 'Opus 5.5' },
  context_window: { used_percentage: percent },
  rate_limits: {
    five_hour: { used_percentage: 42, resets_at: 4102444800 },
    seven_day: { used_percentage: 9.6, resets_at: 4102444800 }
  }
})
fetch('http://127.0.0.1:' + env.ORCA_AGENT_HOOK_PORT + '/statusline/claude', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/x-www-form-urlencoded',
    'X-Orca-Agent-Hook-Token': env.ORCA_AGENT_HOOK_TOKEN
  },
  body: new URLSearchParams({
    paneKey: env.ORCA_PANE_KEY,
    configDir: env.CLAUDE_CONFIG_DIR || '',
    env: env.ORCA_AGENT_HOOK_ENV || '',
    version: env.ORCA_AGENT_HOOK_VERSION || '',
    payload
  })
}).catch(() => {})
`

async function showChat(page: Page, args: { worktreeId: string; tabId: string }): Promise<void> {
  await page.evaluate(({ worktreeId, tabId }) => {
    const state = window.__store!.getState()
    const unified = (state.unifiedTabsByWorktree[worktreeId] ?? []).find(
      (one) => one.contentType === 'terminal' && one.entityId === tabId
    )
    if (!unified) {
      throw new Error('unified terminal tab not found')
    }
    state.toggleTabViewMode(unified.id)
  }, args)
}

async function setWindowWidth(app: ElectronApplication, page: Page, width: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => {
    const window_ = BrowserWindow.getAllWindows()[0]
    window_?.setMinimumSize(320, 400)
    window_?.setSize(size, 900)
  }, width)
  await expect.poll(async () => page.evaluate(() => window.innerWidth)).toBe(width)
}

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(async () =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

test.describe('Chat composer footer (ORCA-1687)', () => {
  test('shows machine and folder at once, then the pane’s live context and quota', async ({
    electronApp,
    orcaPage
  }) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-statusline-'))
    const script = path.join(dir, 'report.js')
    writeFileSync(script, REPORTER)
    try {
      await waitForSessionReady(orcaPage)
      const worktreeId = await waitForActiveWorktree(orcaPage)
      await ensureTerminalVisible(orcaPage)
      await waitForActiveTerminalManager(orcaPage, 30_000)
      await writeSettings(orcaPage, {
        experimentalNativeChat: true,
        nativeChatComposerDetails: true
      })
      const descriptor = await waitForActivePaneHookDescriptor(orcaPage)
      const tabId = descriptor.paneKey.split(':')[0]
      const ptyId = await waitForActivePanePtyId(orcaPage)
      await orcaPage.evaluate(
        ({ paneKey, worktreeId }) => {
          window.__store?.getState().setAgentStatus(
            paneKey,
            // Why model here: upstream's pill reads the model Claude's hooks report on the pane's status.
            { state: 'done', prompt: '', agentType: 'claude', model: 'claude-opus-5-5' },
            'Claude',
            undefined,
            { worktreeId }
          )
        },
        { paneKey: descriptor.paneKey, worktreeId }
      )
      const screenshotDir = path.join(
        process.cwd(),
        'validation-screenshots',
        'native-chat-composer-footer'
      )
      mkdirSync(screenshotDir, { recursive: true })

      await showChat(orcaPage, { worktreeId, tabId })
      await expect(orcaPage.locator('[data-native-chat-root="true"]:visible')).toHaveCount(1, {
        timeout: 15_000
      })
      // Why: one row: upstream's details row (host, folder, branch) with our meters at its end.
      const footer = orcaPage.locator('[data-native-chat-root="true"]:visible').last()
      const row = footer.locator('xpath=.//*[@data-native-chat-footer-meters]/..')
      await expect(footer.locator('[data-native-chat-footer-host]')).toHaveAttribute(
        'aria-label',
        /\S/,
        { timeout: 15_000 }
      )
      await expect(orcaPage.locator('[data-native-chat-composer-footer]')).toHaveCount(0)
      await expect(footer.locator('[data-native-chat-footer-meters]')).toHaveCount(0)
      await orcaPage.screenshot({ path: path.join(screenshotDir, '01-machine-and-folder.png') })

      await execInTerminal(orcaPage, ptyId, `node ${JSON.stringify(script)} 35`)
      await expect(footer).toContainText('35%', { timeout: 15_000 })
      await expect(footer.getByLabel('Context used: 35%')).toBeVisible()
      await expect(
        footer.getByLabel('5-hour limit: 42% used · 7-day limit: 10% used')
      ).toBeVisible()
      // C3: the composer's model pill names the model the pane reported, not a generic "Model".
      const pill = orcaPage.locator('[data-native-chat-root="true"]:visible')
      await expect(pill.getByText('Opus 5.5', { exact: true })).toBeVisible({ timeout: 15_000 })

      await execInTerminal(orcaPage, ptyId, `node ${JSON.stringify(script)} 61`)
      await expect(footer).toContainText('61%', { timeout: 15_000 })

      const composer = orcaPage.locator('[data-native-chat-root="true"]:visible').last()
      // ORCA-1731: the footer's account badge before (no size token: inherited) and after upstream's text-2xs/3xs.
      const footerRow = await row.boundingBox()
      if (footerRow) {
        const clip = {
          x: footerRow.x,
          y: footerRow.y - 8,
          width: footerRow.width,
          height: footerRow.height + 16
        }
        const sizeTokens = (value: string | null): Promise<void> =>
          orcaPage.evaluate((v) => {
            for (const name of ['--text-2xs', '--text-3xs']) {
              if (v === null) {
                document.documentElement.style.removeProperty(name)
              } else {
                document.documentElement.style.setProperty(name, v)
              }
            }
          }, value)
        await sizeTokens('initial')
        await orcaPage.screenshot({
          path: path.join(screenshotDir, 'badge-before-tokens.png'),
          clip
        })
        await sizeTokens(null)
        await orcaPage.screenshot({
          path: path.join(screenshotDir, 'badge-after-tokens.png'),
          clip
        })
      }
      for (const theme of ['dark', 'light'] as const) {
        await setTheme(orcaPage, theme)
        for (const [name, width] of [
          ['narrow', 960],
          ['minimum', 760],
          ['default', 1280],
          ['wide', 1800]
        ] as const) {
          await setWindowWidth(electronApp, orcaPage, width)
          const rowBox = await row.boundingBox()
          // Why: one row at every width; a wrapped row is taller than its 22 px height.
          expect(rowBox?.height ?? 0).toBeLessThanOrEqual(23)
          // Why: the footer shares the composer's column; it must never run past the message box.
          const field = await composer
            .locator('[data-composer-field] > div > div')
            .last()
            .boundingBox()
          if (rowBox && field) {
            expect(rowBox.x).toBeGreaterThanOrEqual(field.x - 14)
            expect(rowBox.x + rowBox.width).toBeLessThanOrEqual(field.x + field.width + 1)
          }
          // Why: the meters at the row's end keep their size and stay inside the message box.
          const meters = await footer.locator('[data-native-chat-footer-meters]').boundingBox()
          const parts = await row.evaluate((el) =>
            [...el.children].map(
              (c) => `${c.tagName}:${Math.round(c.getBoundingClientRect().width)}`
            )
          )
          // Why: folder and branch truncate side by side; neither is squeezed out while the other keeps its full width.
          if (name !== 'minimum') {
            expect(
              parts.filter((part) => Number(part.split(':')[1]) > 0).length
            ).toBeGreaterThanOrEqual(3)
          }
          expect(meters?.width ?? 0).toBeGreaterThan(30)
          // Why: the meters read at the details row's type size, weight, color and icon height.
          const type = await row.evaluate((el) => {
            const m = el.querySelector('[data-native-chat-footer-meters]') as HTMLElement
            const badge = m.querySelector('[data-native-chat-footer-account]')
            const icon = el.querySelector('svg')
            const label = el.querySelector('button span.text-ellipsis') as HTMLElement
            const pct = [...m.querySelectorAll('span')].find((n) =>
              (n.textContent ?? '').endsWith('%')
            )
            const cs = (n: Element) => getComputedStyle(n)
            return {
              row: [cs(label).fontSize, cs(label).fontWeight, cs(label).color],
              meters: pct ? [cs(pct).fontSize, cs(pct).fontWeight, cs(pct).color] : [],
              badgeH: badge?.getBoundingClientRect().height ?? 0,
              iconH: icon?.getBoundingClientRect().height ?? 0
            }
          })
          expect(type.meters).toEqual(type.row)
          expect(type.badgeH).toBeLessThanOrEqual(type.iconH + 0.5)
          if (meters && field) {
            expect(meters.x + meters.width).toBeLessThanOrEqual(field.x + field.width + 1)
          }
          // Why: the owner treats any overlap in the composer's row as a release blocker.
          const buttons = await composer
            .locator('[data-composer-field] button:visible')
            .evaluateAll((nodes) =>
              nodes.map((node) => {
                const r = node.getBoundingClientRect()
                return {
                  name: node.getAttribute('aria-label') ?? node.textContent ?? '',
                  x: r.x,
                  y: r.y,
                  w: r.width,
                  h: r.height
                }
              })
            )
          for (const [i, a] of buttons.entries()) {
            for (const b of buttons.slice(i + 1)) {
              const overlap =
                a.w > 0 &&
                b.w > 0 &&
                a.x + 1 < b.x + b.w &&
                b.x + 1 < a.x + a.w &&
                a.y + 1 < b.y + b.h &&
                b.y + 1 < a.y + a.h
              expect(overlap, `${name}: ${JSON.stringify(a)} overlaps ${JSON.stringify(b)}`).toBe(
                false
              )
            }
          }
          const chat = await composer.boundingBox()
          if (rowBox && chat) {
            await orcaPage.screenshot({
              path: path.join(screenshotDir, `footer-${name}-${theme}.png`),
              clip: { x: chat.x, y: rowBox.y - 110, width: chat.width, height: 140 }
            })
          }
        }
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

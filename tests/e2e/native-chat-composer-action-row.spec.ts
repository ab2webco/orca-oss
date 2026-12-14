/**
 * ORCA-1687 C5: the composer's action row never lets one control cover another. In a narrow chat
 * the right group (model, mic, send) wraps below "+", history and the mode pill.
 */

import { mkdirSync } from 'node:fs'
import path from 'node:path'
import type { ElectronApplication, Locator, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActiveTerminalManager } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'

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

function toBox(rect: { x: number; y: number; width: number; height: number } | null): {
  x: number
  y: number
  w: number
  h: number
} {
  if (!rect) {
    throw new Error('control has no layout box')
  }
  return { x: rect.x, y: rect.y, w: rect.width, h: rect.height }
}

async function box(locator: Locator): Promise<{ x: number; y: number; w: number; h: number }> {
  const rect = await locator.boundingBox()
  if (!rect) {
    throw new Error('control has no layout box')
  }
  return { x: rect.x, y: rect.y, w: rect.width, h: rect.height }
}

function overlaps(a: Awaited<ReturnType<typeof box>>, b: Awaited<ReturnType<typeof box>>): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

test.describe('Chat composer action row (ORCA-1687 C5)', () => {
  test('no control covers another at any width, and Claude gets a history button', async ({
    electronApp,
    orcaPage
  }) => {
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    await waitForActiveTerminalManager(orcaPage, 30_000)
    await writeSettings(orcaPage, { experimentalNativeChat: true })
    const descriptor = await waitForActivePaneHookDescriptor(orcaPage)
    await orcaPage.evaluate(
      ({ paneKey, worktreeId }) => {
        window.__store
          ?.getState()
          .setAgentStatus(
            paneKey,
            { state: 'done', prompt: '', agentType: 'claude' },
            'Claude',
            undefined,
            { worktreeId }
          )
      },
      { paneKey: descriptor.paneKey, worktreeId }
    )
    await showChat(orcaPage, { worktreeId, tabId: descriptor.paneKey.split(':')[0] })
    const chat = orcaPage.locator('[data-native-chat-root="true"]:visible')
    await expect(chat).toHaveCount(1, { timeout: 15_000 })
    const attach = chat.getByRole('button', { name: 'Attach file' })
    const history = chat.getByRole('button', { name: 'Past conversations' })
    const model = chat.getByRole('button', { name: /^Model/ }).last()
    const send = chat.getByRole('button', { name: 'Send' })
    await expect(history).toBeVisible({ timeout: 15_000 })
    const dir =
      process.env.CAPTURE_DIR ??
      path.join(process.cwd(), 'validation-screenshots', 'native-chat-action-row')
    mkdirSync(dir, { recursive: true })

    for (const width of [1280, 960, 760]) {
      await setWindowWidth(electronApp, orcaPage, width)
      // Upstream folds Attach and history into "More chat controls" when the chat is narrow.
      const more = chat.getByRole('button', { name: 'More chat controls' })
      let controls: Awaited<ReturnType<typeof box>>[] = []
      // Why: the toolbar re-measures after a resize; read it once it has settled.
      await expect(async () => {
        const shown: Locator[] = []
        for (const control of [attach, history, more, model, send]) {
          if (await control.isVisible()) {
            shown.push(control)
          }
        }
        expect((await history.isVisible()) || (await more.isVisible())).toBe(true)
        controls = await Promise.all(
          shown.map((control) => control.boundingBox({ timeout: 1000 }).then(toBox))
        )
      }).toPass({ timeout: 15_000 })
      // The composer's column: upstream's editor is not a textarea.
      const frame = await box(chat.locator('[data-composer-field] > div > div').last())
      for (const control of controls) {
        // Why: a control pushed past the composer's edge is cut off even when nothing overlaps it.
        expect(control.x).toBeGreaterThanOrEqual(frame.x - 1)
        expect(control.x + control.w).toBeLessThanOrEqual(frame.x + frame.w + 1)
      }
      for (const [i, a] of controls.entries()) {
        for (const b of controls.slice(i + 1)) {
          expect(overlaps(a, b)).toBe(false)
        }
      }
      const field = frame
      await orcaPage.screenshot({
        path: path.join(dir, `action-row-${width}.png`),
        clip: { x: field.x - 30, y: field.y - 20, width: field.w + 60, height: 360 }
      })
    }
  })
})

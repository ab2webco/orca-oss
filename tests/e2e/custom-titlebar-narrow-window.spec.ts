import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'

const CAPTURE_WIDTHS = [1440, 768, 390, 320]
const CUSTOM_TITLEBAR_USER_AGENTS = {
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/146 Safari/537.36',
  linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/146 Safari/537.36'
}

type ControlPlacement = { label: string; hit: boolean; underWindowControls: boolean }
type NarrowChrome = { controls: ControlPlacement[]; toggleOverTerminal: boolean; terminals: number }

// One read per width: whether a click at each control's center reaches it, and what the toggle covers.
function readNarrowChrome(page: Page): Promise<NarrowChrome> {
  return page.evaluate(() => {
    const overlaps = (a: DOMRect, b: DOMRect): boolean =>
      a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom
    const visible = (node: Element): boolean => node.getBoundingClientRect().width > 0
    const windowControls = document.querySelector('.window-controls')!.getBoundingClientRect()
    const toggleNode = [...document.querySelectorAll('[data-right-sidebar-toggle]')].find(visible)
    const targets: [string, Element | null | undefined][] = [
      ['Go back', document.querySelector('[aria-label="Go back"]')],
      ['Go forward', document.querySelector('[aria-label="Go forward"]')],
      ['Toggle right sidebar', toggleNode]
    ]
    const controls = targets.map(([label, node]) => {
      if (!node) {
        return { label, hit: false, underWindowControls: false }
      }
      const box = node.getBoundingClientRect()
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      return {
        label,
        hit: Boolean(hit && node.contains(hit)),
        underWindowControls: overlaps(box, windowControls)
      }
    })
    const toggle = toggleNode?.getBoundingClientRect()
    const terminals = [...document.querySelectorAll('.xterm-screen')].filter(visible)
    return {
      controls,
      terminals: terminals.length,
      toggleOverTerminal: Boolean(
        toggle && terminals.some((screen) => overlaps(toggle, screen.getBoundingClientRect()))
      )
    }
  })
}

// ORCA-1247: Windows and Linux draw a fixed 138px window-control strip at the top right. At 320 it
// covered the left sidebar header's Back/Forward, and the right toggle dropped under it covered the
// end of the terminal's first line.
for (const [platform, userAgent] of Object.entries(CUSTOM_TITLEBAR_USER_AGENTS)) {
  test(`with the ${platform} titlebar a narrow window keeps Back, Forward and the right toggle clear`, async ({
    orcaPage
  }, testInfo) => {
    await orcaPage.addInitScript((agent) => {
      Object.defineProperty(navigator, 'userAgent', { get: () => agent, configurable: true })
    }, userAgent)
    await orcaPage.reload({ waitUntil: 'domcontentloaded' })
    await orcaPage.waitForFunction(() => Boolean(window.__store), null, { timeout: 30_000 })
    await waitForSessionReady(orcaPage)
    await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    await writeSettings(orcaPage, { uiLanguage: 'en' })
    await expect(orcaPage.locator('.window-controls')).toBeVisible()
    await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      state.setSidebarOpen(true)
      state.setRightSidebarOpen(false)
    })

    for (const width of [390, 320]) {
      await orcaPage.setViewportSize({ width, height: 844 })
      await expect(orcaPage.locator('.xterm-screen:visible').first()).toBeVisible()
      // Why a poll: the sidebar narrows on the window's resize event, which a never-shown CI window delivers late.
      await expect
        .poll(async () => (await readNarrowChrome(orcaPage)).controls.every((one) => one.hit), {
          timeout: 10_000
        })
        .toBe(true)
        .catch(() => undefined)
      const chrome = await readNarrowChrome(orcaPage)
      expect
        .soft(chrome.terminals, `no terminal at ${width}, so the toggle check proves nothing`)
        .toBeGreaterThan(0)
      expect.soft(chrome.controls, `the header controls at ${width}`).toEqual([
        { label: 'Go back', hit: true, underWindowControls: false },
        { label: 'Go forward', hit: true, underWindowControls: false },
        { label: 'Toggle right sidebar', hit: true, underWindowControls: false }
      ])
      expect
        .soft(chrome.toggleOverTerminal, `the right toggle covers the terminal at ${width}`)
        .toBe(false)
    }

    for (const width of CAPTURE_WIDTHS) {
      await orcaPage.setViewportSize({ width, height: 844 })
      for (const theme of ['dark', 'light'] as const) {
        await writeSettings(orcaPage, { theme })
        const name = `${platform}-${width}-${theme}.png`
        const shot = await orcaPage.screenshot({ path: testInfo.outputPath(name) })
        // Why attached: CI keeps test-results only on failure; the JSON report carries the captures on green runs too.
        await testInfo.attach(name, { body: shot, contentType: 'image/png' })
      }
    }
  })
}

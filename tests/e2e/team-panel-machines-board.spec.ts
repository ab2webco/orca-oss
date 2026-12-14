import type { ElementHandle, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { setTheme, THEMES, WIDTHS } from './helpers/settings-window'
import { writeSettings } from './helpers/settings-write'
import { closeTeamHosts, openTeamHosts } from './helpers/agent-home'
import { openHostsBoard } from './helpers/team-machines-seed'

const LANGUAGES = ['en', 'es'] as const
// Why: the full capture matrix outruns the CI test budget; ORCA_CAPTURE_EVIDENCE=1 runs it locally.
const CAPTURE_EVIDENCE = process.env.ORCA_CAPTURE_EVIDENCE === '1'
const CHECK_WIDTHS = CAPTURE_EVIDENCE ? WIDTHS : ([1440, 320] as const)
const CHECK_THEMES = CAPTURE_EVIDENCE ? THEMES : (['dark'] as const)
// Why tall: the board must be captured whole, not cut at the panel's fold.
const CAPTURE_HEIGHT = 2200

const COPY = {
  en: {
    busy: 'Busy',
    unknown: 'Unknown',
    lastSignal: /^Last signal \d+ min ago$/,
    reconnect: 'Reconnect',
    advisorRouting: 'Advisor routing: router off, Agent hooks in account settings',
    advisorIdle: 'Advisor not routing: router off, no Agent hooks'
  },
  es: {
    busy: 'Ocupada',
    unknown: 'Desconocida',
    lastSignal: /^Última señal hace \d+ min$/,
    reconnect: 'Reconectar',
    advisorRouting:
      'El Advisor enruta: router apagado, hooks de Agent en la configuración de las cuentas',
    advisorIdle: 'El Advisor no enruta: router apagado, sin hooks de Agent'
  }
} as const

// Why leave and come back: the hosts section re-reads on mount, far sooner than its 20 s poll.
async function rereadPanel(page: Page): Promise<void> {
  await closeTeamHosts(page)
  await openTeamHosts(page)
}

// Why two frames: a check read right after a resize can still see the wider layout.
const settleLayout = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
  )

test('the Machines board draws each host collapsed with its CPU, memory and disk, opens a busy one, and keeps a choice (ORCA-1252)', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(CAPTURE_EVIDENCE ? 1_200_000 : 600_000)
  const agent = createStdinLoggingAgent()
  try {
    const panel = await openHostsBoard(electronApp, orcaPage, agent.command)
    const row = (name: string) => panel.locator(`[data-team-machine="${name}"]`)

    for (const language of LANGUAGES) {
      const words = COPY[language]
      await writeSettings(orcaPage, { uiLanguage: language })
      await orcaPage.setViewportSize({ width: 1440, height: CAPTURE_HEIGHT })
      await rereadPanel(orcaPage)
      await expect(row('buildbox')).toBeVisible({ timeout: 30_000 })

      await expect(row('studio')).toHaveAttribute('data-state', 'closed')
      await expect(row('studio').locator('[data-team-machine-gauge="cpu"]')).toHaveText('CPU12%')
      await expect(row('buildbox'), 'a busy host starts open').toHaveAttribute('data-state', 'open')
      await expect(row('buildbox')).toContainText(words.busy)
      await expect(row('buildbox').locator('[data-team-machine-readout="cpu"]')).toContainText(
        '96%'
      )
      // An older host's missing figures read unknown, never 0.
      await expect(row('veteran').locator('[data-team-machine-gauge="cpu"]')).toContainText('—')
      await expect(row('veteran').locator('[data-team-machine-gauge="disk"]')).toContainText('—')
      await expect(row('veteran')).not.toContainText('0%')
      await expect(row('veteran')).toContainText(words.unknown)
      // V30's offline footer: the last signal Orca saw, and Reconnect.
      await expect(row('nas-02').locator('[data-team-machine-last-signal]')).toHaveText(
        words.lastSignal
      )
      await expect(row('nas-02').locator('[data-team-machine-reconnect]')).toHaveText(
        words.reconnect
      )
      // Each host its own Jev; an older host says nothing rather than "not installed".
      await expect(row('local').locator('[data-team-machine-advisor="idle"]')).toHaveText(
        words.advisorIdle
      )
      await expect(row('studio').locator('[data-team-machine-advisor="routing"]')).toHaveText(
        words.advisorRouting
      )
      await expect(row('buildbox').locator('[data-team-machine-advisor="none"]')).toBeVisible()
      await expect(row('veteran').locator('[data-team-machine-advisor]')).toHaveCount(0)

      // The strip: 3 of 6 ready (atelier unregistered, veteran unknown, nas-02 offline), 5 of 17 agents.
      const figure = (name: string) =>
        panel.locator(`[data-team-machines-summary] [data-team-machines-figure="${name}"]`)
      await expect(figure('ready')).toContainText(/3 (of|de) 6/)
      await expect(figure('agents')).toContainText(/5 (of|de) 17/)
      await expect(figure('agents')).toContainText(/6 (slots free|lugares libres)/)
      await expect(figure('warned')).toHaveText(/1.*buildbox$/)

      await orcaPage.mouse.move(0, 0)
      for (const width of CHECK_WIDTHS) {
        await orcaPage.setViewportSize({ width, height: CAPTURE_HEIGHT })
        for (const theme of CHECK_THEMES) {
          await setTheme(orcaPage, theme)
          await settleLayout(orcaPage)
          const label = `machines ${width} ${theme} ${language}`
          const overflow = await panel.evaluate((node) => node.scrollWidth - node.clientWidth)
          expect(overflow, `panel overflows: ${label}`).toBeLessThanOrEqual(0)
          // Why: a long status once squeezed a host's name to nothing, with no sideways scroll.
          const cutNames = await panel
            .locator('[data-team-machine-name]')
            .evaluateAll((names) =>
              names.filter((one) => one.scrollWidth > one.clientWidth).map((one) => one.textContent)
            )
          expect.soft(cutNames, `host names cut: ${label}`).toEqual([])
          // Why: the status and the launch note say what to do; an ellipsis hid them at 320 and 390.
          const cutSentences = await panel
            .locator(
              '[data-team-machine-status], [data-team-machine-launch], [data-team-machine-offline]'
            )
            .evaluateAll((lines) =>
              lines
                .filter((line) =>
                  [line, ...line.querySelectorAll('*')].some(
                    (one) =>
                      one.scrollWidth > one.clientWidth + 1 ||
                      one.scrollHeight > one.clientHeight + 1
                  )
                )
                .map((one) => one.textContent)
            )
          expect.soft(cutSentences, `status or note cut: ${label}`).toEqual([])
          // Why: an open card's bars once shrank to no width beside its big readouts.
          const flatBars = await panel
            .locator(
              '[data-team-machine-gauge] [role="img"], [data-team-machine-readout] [role="img"]'
            )
            .evaluateAll((bars) =>
              bars
                .filter((bar) => bar.getBoundingClientRect().width < 8)
                .map((bar) => bar.getAttribute('aria-label'))
            )
          expect.soft(flatBars, `bars with no width: ${label}`).toEqual([])
          // Why: a long label once ran past its strip tile and was clipped, in Spanish at 1440.
          const spilled = await panel
            .locator('[data-team-machines-figure]')
            .evaluateAll((figures) =>
              figures
                .filter((one) => one.scrollWidth > one.clientWidth)
                .map((one) => one.getAttribute('data-team-machines-figure'))
            )
          expect.soft(spilled, `strip figures spill: ${label}`).toEqual([])
          if (CAPTURE_EVIDENCE) {
            await panel.screenshot({
              animations: 'disabled',
              path: testInfo.outputPath(`machines-${language}-${width}-${theme}.png`)
            })
          }
        }
      }
    }

    // The user's open or closed choice outlives leaving Settings and coming back.
    await orcaPage.setViewportSize({ width: 1440, height: CAPTURE_HEIGHT })
    await row('studio').getByRole('button').first().click()
    await row('buildbox').getByRole('button').first().click()
    await rereadPanel(orcaPage)
    await expect(row('studio')).toHaveAttribute('data-state', 'open')
    await expect(row('buildbox')).toHaveAttribute('data-state', 'closed')
    await expect(row('studio').locator('[data-team-machine-readout="disk"]')).toContainText('%')
    if (CAPTURE_EVIDENCE) {
      await setTheme(orcaPage, 'dark')
      await panel.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath('machines-es-1440-dark-studio-open.png')
      })
    }
  } finally {
    agent.dispose()
  }
})

/**
 * Sizes the strip's container for each panel width from `from` to `to` and lists where a tile draws
 * its number over its label, lets text leave the tile, or splits "N of M".
 * Why in one evaluate: a sidebar resize and a round trip per width ran past the CI test budget.
 */
function sweepStrip(
  strip: HTMLElement,
  { range: [from, to], panel }: { range: [number, number]; panel: HTMLElement }
): string[] {
  const container = strip.parentElement!
  // Why an offset: the container sits inside the section's padding and border.
  const inset = panel.getBoundingClientRect().width - container.getBoundingClientRect().width
  const textBox = (node: Element): DOMRect => {
    const range = document.createRange()
    range.selectNodeContents(node)
    return range.getBoundingClientRect()
  }
  const meets = (a: DOMRect, b: DOMRect): boolean =>
    a.left < b.right - 0.5 &&
    b.left < a.right - 0.5 &&
    a.top < b.bottom - 0.5 &&
    b.top < a.bottom - 0.5
  const faults: string[] = []
  try {
    for (let width = from; width <= to; width++) {
      container.style.width = `${width - inset}px`
      for (const tile of strip.querySelectorAll<HTMLElement>('[data-team-machines-figure]')) {
        const box = tile.getBoundingClientRect()
        const name = `${width}: ${tile.dataset.teamMachinesFigure} (${getComputedStyle(tile).display}, ${Math.round(box.width)}px)`
        const label = tile.querySelector('[data-team-machines-label]')!
        const value = tile.querySelector('[data-team-machines-value]')!
        if (meets(textBox(label), textBox(value))) {
          faults.push(`${name}: number over its label`)
        }
        for (const part of [label, value, ...tile.querySelectorAll('[data-team-machines-lines]')]) {
          const text = textBox(part)
          if (text.left < box.left - 0.5 || text.right > box.right + 0.5) {
            faults.push(`${name}: "${part.textContent}" leaves the tile`)
          }
        }
        const total = value.querySelector('small')
        if (total && total.getClientRects().length > 1) {
          faults.push(`${name}: "${total.textContent}" split over lines`)
        }
      }
    }
  } finally {
    container.style.width = ''
  }
  return faults
}

test('the summary strip keeps each number clear of its label at every sidebar width (ORCA-1316)', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(CAPTURE_EVIDENCE ? 600_000 : 180_000)
  const agent = createStdinLoggingAgent()
  try {
    const panel = await openHostsBoard(electronApp, orcaPage, agent.command)
    const strip = panel.locator('[data-team-machines-summary]')
    // Why a wide window: the sidebar is clamped to the room the window leaves it.
    await orcaPage.setViewportSize({ width: 1440, height: 900 })
    const defaultWidth = await orcaPage.evaluate(() => window.__store!.getState().rightSidebarWidth)
    const setWidth = async (width: number): Promise<void> => {
      await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), width)
      await settleLayout(orcaPage)
    }
    for (const language of LANGUAGES) {
      await writeSettings(orcaPage, { uiLanguage: language })
      await rereadPanel(orcaPage)
      await expect(strip).toBeVisible({ timeout: 30_000 })
      const started = Date.now()
      // Why the board's own element: openTeamHosts is the one place that knows where it lives.
      const board = (await panel.elementHandle()) as ElementHandle<HTMLElement>
      const faults = await strip.evaluate(sweepStrip, {
        range: [219, 600] as [number, number],
        panel: board
      })
      await board.dispose()
      testInfo.annotations.push({
        type: 'sweep',
        description: `${language}: 382 widths in ${Date.now() - started} ms`
      })
      expect.soft(faults, `strip faults in ${language}`).toEqual([])
      if (CAPTURE_EVIDENCE) {
        await orcaPage.mouse.move(0, 0)
        for (const [width, name] of [
          [defaultWidth, `default-${defaultWidth}`],
          ...[219, 260, 317, 320, 340, 350, 600].map((one) => [one, String(one)] as const)
        ] as const) {
          await setWidth(width)
          for (const theme of THEMES) {
            await setTheme(orcaPage, theme)
            await settleLayout(orcaPage)
            await panel.screenshot({
              animations: 'disabled',
              path: testInfo.outputPath(`strip-${language}-${name}-${theme}.png`)
            })
          }
        }
      }
    }
    await setWidth(defaultWidth)
  } finally {
    agent.dispose()
  }
})

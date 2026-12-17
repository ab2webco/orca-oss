/**
 * ORCA-1755: while a chat turn runs, the activity line's loading icon carries the rotate animation
 * (an hourglass under reduced motion), and the line leaves the moment the turn stops. Driven by
 * the scripted fake `codex app-server`; the indicator is the same for Claude, Codex and team chats.
 */

import type { Page } from '@stablyai/playwright-test'
import { writeFileSync } from 'node:fs'
import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import { installFakeCodex, openCodexChat, sendInCodexChat } from './helpers/codex-chat-fake'

const fake = installFakeCodex()
test.use({ launchEnv: fake.env })

const ACTIVITY = '[data-native-chat-turn-activity="true"]'

type IndicatorStyle = {
  spinner: { display: string; animationName: string; animationDuration: string; running: number }
  hourglassDisplay: string
  liveRunPulse: string | null
}

// Computed style, not frames: the never-shown E2E window does not advance CSS animations.
async function readIndicator(page: Page): Promise<IndicatorStyle> {
  return page.evaluate((selector) => {
    const line = document.querySelector(selector)
    const spinner = line?.querySelector<HTMLElement>('.loading-spinner')
    const hourglass = line?.querySelector<SVGElement>('svg.lucide-hourglass')
    if (!spinner || !hourglass) {
      throw new Error('activity line indicator not found')
    }
    const style = getComputedStyle(spinner)
    const pulse = document.querySelector('[data-native-chat-tool-run-state="live"] .animate-pulse')
    return {
      spinner: {
        display: style.display,
        animationName: style.animationName,
        animationDuration: style.animationDuration,
        running: spinner
          .getAnimations()
          .filter(
            (one) =>
              'animationName' in one &&
              one.animationName === 'agent-spinner-rotate' &&
              one.playState === 'running'
          ).length
      },
      hourglassDisplay: getComputedStyle(hourglass).display,
      liveRunPulse: pulse ? getComputedStyle(pulse).animationName : null
    }
  }, ACTIVITY)
}

test('the Working line spins while a turn runs and leaves when it stops', async ({
  orcaPage
}, testInfo) => {
  test.setTimeout(120_000)
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await writeSettings(orcaPage, {
    agentDefaultSurface: 'chat',
    experimentalNativeChat: true,
    theme: 'light'
  })
  await openCodexChat(orcaPage)
  await expect(orcaPage.getByText('Start a chat with Codex')).toBeVisible({ timeout: 20_000 })

  await sendInCodexChat(orcaPage, 'Where am I?')
  await expect(orcaPage.getByText('Run a command?').first()).toBeVisible({ timeout: 30_000 })
  // Denied, the fake keeps the turn open until Stop.
  await orcaPage
    .getByRole('button', { name: /^Deny$/ })
    .first()
    .click()
  const line = orcaPage.locator(ACTIVITY)
  await expect(line).toBeVisible({ timeout: 15_000 })

  const moving = await readIndicator(orcaPage)
  await orcaPage.emulateMedia({ reducedMotion: 'reduce' })
  const reduced = await readIndicator(orcaPage)
  await line.screenshot({ path: testInfo.outputPath('working-line-reduced-motion.png') })
  await orcaPage.emulateMedia({ reducedMotion: null })
  await line.screenshot({ path: testInfo.outputPath('working-line.png') })
  writeFileSync(
    testInfo.outputPath('working-line-style.json'),
    JSON.stringify({ moving, reduced }, null, 2)
  )

  expect(moving.spinner).toMatchObject({
    animationName: 'agent-spinner-rotate',
    animationDuration: '1s',
    running: 1
  })
  expect(moving.spinner.display).not.toBe('none')
  expect(moving.hourglassDisplay).toBe('none')
  // Reduced motion trades the spinner for the hourglass, never a stilled spinner.
  expect(reduced.spinner.display).toBe('none')
  expect(reduced.hourglassDisplay).not.toBe('none')

  await orcaPage.getByRole('button', { name: 'Stop the agent' }).click()
  await expect(line).toBeHidden({ timeout: 15_000 })
})

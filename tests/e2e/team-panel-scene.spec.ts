import { rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Locator, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import {
  agentHome,
  expandHomeScene,
  hoverAdvisor,
  openLeadHome,
  openMemberHome
} from './helpers/agent-home'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { OrchestratorGameState } from '../../src/shared/orchestrator-game-state'
import type { RuntimeTerminalListResult } from '../../src/shared/runtime-types'

const WIDTHS = [1440, 768, 390, 320]
const LONG_COMMAND =
  'cat /Users/dev/orca/src/renderer/src/components/team-scene/TeamSceneBubbles.tsx'
const ART_STYLES = ['figures', 'office'] as const
const ADVISOR_STYLES = ['pixel', ...ART_STYLES] as const
const ART_STAGE_HEIGHT = 176
const COPY = {
  en: { label: 'Live team scene' },
  es: { label: 'Escena en vivo del equipo' }
} as const
// Why by role and name: Pixel's thought cloud is a canvas too.
const sceneCanvasIn = (root: Locator): Locator => root.getByRole('img', { name: COPY.en.label })

// Why sampled: a mounted canvas that never painted is still visible; varied pixels prove a frame.
async function paintedColors(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-team-scene] [role="img"]')
    const g = canvas?.getContext('2d')
    if (!canvas || !g || canvas.width === 0) {
      return 0
    }
    const { data } = g.getImageData(0, 0, canvas.width, canvas.height)
    const seen = new Set<number>()
    for (let i = 0; i < data.length; i += 4 * 97) {
      seen.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!)
    }
    return seen.size
  })
}

// Why reported: a slow runner slows the walking, though the advisor's fade keeps real time.
async function frameRate(page: Page): Promise<string> {
  return page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        const start = performance.now()
        let frames = 0
        const tick = (now: number): void => {
          frames += 1
          if (now - start < 2000) {
            requestAnimationFrame(tick)
          } else {
            resolve(
              `${frames / 2} frames/s, reduced motion ${reduced}, ${document.visibilityState}`
            )
          }
        }
        requestAnimationFrame(tick)
        setTimeout(() => resolve(`${frames} frames in 5 s, reduced motion ${reduced}`), 5000)
      })
  )
}

type BubbleBox = { left: number; right: number; top: number; bottom: number }

// Why one read: the advisor's bubble fades on a timer, so two separate reads can straddle it.
async function shownBubbles(
  page: Page
): Promise<{ advisor: BubbleBox | null; lead: BubbleBox | null }> {
  return page.evaluate(() => {
    const boxOf = (key: string) => {
      const node = document.querySelector(`[data-scene-bubble="${key}"]`)
      if (!node || getComputedStyle(node).visibility !== 'visible') {
        return null
      }
      const { left, right, top, bottom } = node.getBoundingClientRect()
      return { left, right, top, bottom }
    }
    return { advisor: boxOf('advisor'), lead: boxOf('lead') }
  })
}

// Why the drawn shape: Pixel's span is larger than the cloud painted in it, so its box proves nothing.
async function linesOffBubble(page: Page, key: string): Promise<string[]> {
  return page.evaluate((bubbleKey) => {
    const bubble = document.querySelector<HTMLElement>(`[data-scene-bubble="${bubbleKey}"]`)
    const text = bubble?.querySelector('span')
    if (!bubble || !text) {
      return [`no ${bubbleKey} bubble`]
    }
    const range = document.createRange()
    range.selectNodeContents(text)
    const lines = [...range.getClientRects()].filter((line) => line.width > 0)
    const canvas = bubble.querySelector('canvas')
    const problems: string[] = []
    if (!canvas) {
      const glass = bubble.getBoundingClientRect()
      lines.forEach((line, i) => {
        if (
          line.left < glass.left + 1 ||
          line.right > glass.right - 1 ||
          line.top < glass.top + 1 ||
          line.bottom > glass.bottom - 1
        ) {
          problems.push(`line ${i + 1} of ${lines.length} leaves the glass bubble`)
        }
      })
      return problems
    }
    const drawn = canvas.getBoundingClientRect()
    const cell = drawn.width / canvas.width
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    // The cloud's fill colours; its outline, shaded lip and the sky around it are off the cloud.
    const fill = new Set(['244,244,240,255', '255,255,255,255'])
    lines.forEach((line, i) => {
      // Why half a px: a glyph box that only touches a cell's edge does not sit on it.
      const x0 = Math.floor((line.left - drawn.left + 0.5) / cell)
      const x1 = Math.floor((line.right - drawn.left - 0.5) / cell)
      const y0 = Math.floor((line.top - drawn.top + 0.5) / cell)
      const y1 = Math.floor((line.bottom - drawn.top - 0.5) / cell)
      let off = 0
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const at = (y * canvas.width + x) * 4
          const inside = x >= 0 && y >= 0 && x < canvas.width && y < canvas.height
          if (!inside || !fill.has(pixels.slice(at, at + 4).join(','))) {
            off += 1
          }
        }
      }
      if (off > 0) {
        problems.push(
          `line ${i + 1} of ${lines.length} (rows ${y0}-${y1}, cols ${x0}-${x1}) has ${off} cells off a ${canvas.width}x${canvas.height} cloud; span ${bubble.style.width}, ${bubble.offsetHeight} px tall`
        )
      }
    })
    return problems
  }, key)
}

// Why the drawn shape again: Pixel's span is larger than its cloud, so only painted cells cover.
// Why one read with `shown`: the advisor's bubble fades on a timer, and a faded one covers nothing.
// Why `forMs`: a bubble that must stay hidden is watched, since a poll would wait out its fade.
async function bubblesOverTag(page: Page, shown: readonly string[], forMs = 0): Promise<string[]> {
  return page.evaluate(
    ({ expected, watchMs }) => {
      const check = (): string[] => {
        const tag = document.querySelector('[data-scene-speaker]')?.getBoundingClientRect()
        if (!tag) {
          return ['no asker tag']
        }
        const visible = [...document.querySelectorAll<HTMLElement>('[data-scene-bubble]')]
          .filter((one) => getComputedStyle(one).visibility === 'visible')
          .map((one) => one.dataset.sceneBubble ?? '')
        if (visible.sort().join() !== [...expected].sort().join()) {
          return [`bubbles shown: ${visible.join(', ') || 'none'}; expected ${expected.join(', ')}`]
        }
        const round = (r: DOMRect) =>
          [r.left, r.top, r.right, r.bottom].map((n) => Math.round(n * 10) / 10).join(',')
        const meets = (r: DOMRect) =>
          r.width > 0 &&
          r.left < tag.right &&
          tag.left < r.right &&
          r.top < tag.bottom &&
          tag.top < r.bottom
        const problems: string[] = []
        for (const bubble of document.querySelectorAll<HTMLElement>('[data-scene-bubble]')) {
          if (getComputedStyle(bubble).visibility !== 'visible') {
            continue
          }
          const key = bubble.dataset.sceneBubble
          const canvas = bubble.querySelector('canvas')
          if (!canvas) {
            const parts = [bubble, ...bubble.querySelectorAll<HTMLElement>('span.absolute')]
            const hit = parts.map((one) => one.getBoundingClientRect()).find(meets)
            if (hit) {
              problems.push(`${key} bubble [${round(hit)}] covers the tag [${round(tag)}]`)
            }
            continue
          }
          const drawn = canvas.getBoundingClientRect()
          const cell = drawn.width / canvas.width
          const pixels = canvas
            .getContext('2d')!
            .getImageData(0, 0, canvas.width, canvas.height).data
          // Why half a px: a cell that only touches the tag's edge does not cover it.
          const x0 = Math.max(0, Math.floor((tag.left - drawn.left + 0.5) / cell))
          const x1 = Math.min(canvas.width - 1, Math.floor((tag.right - drawn.left - 0.5) / cell))
          const y0 = Math.max(0, Math.floor((tag.top - drawn.top + 0.5) / cell))
          const y1 = Math.min(canvas.height - 1, Math.floor((tag.bottom - drawn.top - 0.5) / cell))
          let painted = 0
          for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
              painted += pixels[(y * canvas.width + x) * 4 + 3]! > 0 ? 1 : 0
            }
          }
          if (painted > 0) {
            problems.push(
              `${key} cloud [${round(drawn)}] paints ${painted} cells over the tag [${round(tag)}]`
            )
          }
        }
        return problems
      }
      return new Promise<string[]>((resolve) => {
        const start = performance.now()
        const tick = (): void => {
          const problems = check()
          if (problems.length > 0 || performance.now() - start >= watchMs) {
            resolve(problems)
          } else {
            setTimeout(tick, 50)
          }
        }
        tick()
      })
    },
    { expected: shown, watchMs: forMs }
  )
}

// A card's whole scene line: neither cut at the side nor clamped below.
async function cardLine(card: Locator, selector: string): Promise<string> {
  return card
    .locator(selector)
    .evaluate((line) =>
      line.scrollWidth > line.clientWidth || line.scrollHeight > line.clientHeight
        ? `cut: ${line.textContent}`
        : (line.textContent ?? '')
    )
}

const boxesClash = (a: BubbleBox | null, b: BubbleBox | null): boolean =>
  a !== null &&
  b !== null &&
  a.left < b.right &&
  b.left < a.right &&
  a.top < b.bottom &&
  b.top < a.bottom

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(async () =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

// The live scene in the Team panel, drawn from the lead's own game state (ORCA-1051). Nothing is
// seeded into the panel: a real lead pane, real orchestration members and a real owner question.
test('the Team panel draws the live scene beside a member opened under its header', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(1_200_000)
  const agent = createStdinLoggingAgent()
  let projectYaml = ''
  try {
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    await waitForActivePanePtyId(orcaPage)
    const pane = await waitForActivePaneHookDescriptor(orcaPage)
    const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    const client = new RuntimeClient(userDataDir, 30_000, null, null)
    const lead = (
      await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
        paneKey: pane.paneKey
      })
    ).result.terminal.handle
    await writeSettings(orcaPage, {
      uiLanguage: 'en',
      defaultTuiAgent: 'codex',
      agentCmdOverrides: { codex: agent.command },
      agentDefaultArgs: { codex: '' },
      // Why: the panel draws no Jev row or bubble with the plugin system off.
      pluginSystemEnabled: true
    })

    // Why a foreground process: a lead pane back at its shell is not a live lead.
    await client.call('terminal.send', {
      terminal: lead,
      text: 'node -e "setInterval(() => {}, 1e9)"',
      enter: true
    })
    await expect
      .poll(async () => {
        const registered = await client.call<{ registered: boolean }>('game.leadRegister', {
          terminalHandle: lead,
          project: 'e2e',
          label: 'Alfred'
        })
        return registered.result.registered
      })
      .toBe(true)

    const endpoint = await readHookEndpoint(electronApp)
    // The lead's agent row is posted the way Orca's hooks do; main attaches its terminal handle.
    await emitCodexHookStatus(endpoint, {
      paneKey: pane.paneKey,
      worktreeId,
      state: 'working',
      prompt: 'Lead the team'
    })

    const run = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
      objective: 'Team tab',
      from: lead
    })
    // Why: workerStart resolves `id:` through the runtime's fleet, which can lag the renderer's
    // active worktree; starting a member before it lists the worktree fails with selector_not_found.
    await expect
      .poll(
        async () =>
          (
            await client.call<{ worktrees: { id: string }[] }>('worktree.list', {})
          ).result.worktrees.some((one) => one.id === worktreeId),
        { timeout: 60_000, message: 'the runtime never listed the active worktree' }
      )
      .toBe(true)
    const member = async (ticket: string) => {
      const task = await client.call<{ task: { id: string } }>('orchestration.taskCreate', {
        spec: `Work on ${ticket}`,
        taskTitle: ticket,
        run: run.result.run.id,
        callerTerminalHandle: lead
      })
      const started = await client.call<{
        effects: { kind: string; role?: string; id?: string }[]
      }>('orchestration.workerStart', {
        task: task.result.task.id,
        from: lead,
        worktree: `id:${worktreeId}`,
        displayName: ticket,
        agent: 'codex',
        timeoutMs: 20_000
      })
      const handle = started.result.effects.find(
        (effect) => effect.kind === 'terminal' && effect.role === 'agent'
      )?.id
      expect(handle, `workerStart opened no agent terminal for ${ticket}`).toBeTruthy()
      const listed = await client.call<RuntimeTerminalListResult>('terminal.list')
      const terminal = listed.result.terminals.find((one) => one.handle === handle)
      expect(terminal, `the ${ticket} terminal is not listed`).toBeTruthy()
      return {
        paneKey: `${terminal!.tabId}:${terminal!.leafId}`,
        worktreeId: terminal!.worktreeId
      }
    }
    const members = [await member('ORCA-12'), await member('ORCA-14')]
    const postMemberHooks = async (): Promise<void> => {
      for (const one of members) {
        await emitCodexHookStatus(endpoint, { ...one, state: 'working', prompt: 'Work' })
      }
    }
    const asked = await client.call<{ question: { id: string } }>('game.ownerAsk', {
      worktreeId,
      terminalHandle: lead,
      ticket: 'ORCA-14',
      question: 'Merge #14 now?',
      options: ['Yes', 'No']
    })

    // The runtime itself must report both members before the panel is judged.
    await expect
      .poll(
        async () => {
          await postMemberHooks()
          const state = (
            await client.call<OrchestratorGameState>('game.state', {
              worktreeId,
              terminalHandle: lead,
              paneKey: pane.paneKey
            })
          ).result
          return state.agents.filter((one) => one.isMember && !one.isLeader).length
        },
        { timeout: 90_000, message: 'game.state never listed the two members' }
      )
      .toBe(2)

    // Why reopen: the lead start's panel drew the scene before the members came, and a member
    // arriving mid-scene walks in; this spec judges a scene opened on a seated team.
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))
    const panel = agentHome(orcaPage)
    await expect(panel).toHaveCount(0)
    // The scene lives on the lead's Home, opened to its full height (ORCA-1652).
    await openLeadHome(orcaPage)
    await expandHomeScene(orcaPage)
    const scene = panel.locator('[data-team-scene]')
    await expect(sceneCanvasIn(scene)).toBeVisible({ timeout: 90_000 })
    await expect.poll(() => paintedColors(orcaPage), { timeout: 30_000 }).toBeGreaterThan(8)
    // V28 names the member who asks over its alert (ORCA-1097); ORCA-14 has the open question.
    // Launched as a bare ticket, it carries a roster name (V30), the same one its card shows.
    const askerTag = scene.locator('[data-scene-speaker]')
    await expect(askerTag).toHaveCount(1, { timeout: 30_000 })
    await expect(askerTag).toHaveText(/\S/)
    const askerName = (await askerTag.textContent())!.trim()
    expect(askerName).not.toContain('ORCA-14')
    // Why by key: a member row never prints its raw ticket id (owner rule, the duplicate guard).
    await expect(panel.locator(`[data-agent-home-member="${members[1]!.paneKey}"]`)).toContainText(
      askerName
    )

    for (const language of ['en', 'es'] as const) {
      await writeSettings(orcaPage, { uiLanguage: language })
      await expect(scene.getByRole('img', { name: COPY[language].label })).toBeVisible()
      for (const width of WIDTHS) {
        await orcaPage.setViewportSize({ width, height: 900 })
        for (const theme of ['dark', 'light'] as const) {
          await setTheme(orcaPage, theme)
          const box = await scene.boundingBox()
          const overflow = await panel.evaluate((node) => node.scrollWidth - node.clientWidth)
          expect(
            overflow,
            `panel overflows at ${width}px ${theme} ${language}`
          ).toBeLessThanOrEqual(0)
          testInfo.annotations.push({
            type: 'team-scene',
            description: `${language} ${width} ${theme}: ${Math.round(box?.width ?? 0)}x${Math.round(box?.height ?? 0)}`
          })
          await expect.poll(() => paintedColors(orcaPage)).toBeGreaterThan(8)
          await scene.screenshot({
            path: testInfo.outputPath(`team-scene-${language}-${width}-${theme}.png`)
          })
          await orcaPage.screenshot({
            path: testInfo.outputPath(`team-panel-scene-${language}-${width}-${theme}.png`)
          })
        }
      }
    }

    // Quest's bundled art, through the real setting. The attribute names what drew, so art that
    // failed to load in this build falls to Pixel and stops here (ORCA-1052).
    await writeSettings(orcaPage, { uiLanguage: 'en' })
    for (const style of ART_STYLES) {
      await writeSettings(orcaPage, {
        orchestratorGame: { panel: { style, diorama: false, quality: 'low' } }
      })
      await expect(sceneCanvasIn(panel.locator(`[data-team-scene="${style}"]`))).toBeVisible({
        timeout: 30_000
      })
      await expect(askerTag).toHaveCount(1)
      for (const width of WIDTHS) {
        await orcaPage.setViewportSize({ width, height: 900 })
        for (const theme of ['dark', 'light'] as const) {
          await setTheme(orcaPage, theme)
          const box = await scene.boundingBox()
          expect(box?.height, `${style} stage at ${width}px ${theme}`).toBeGreaterThanOrEqual(
            ART_STAGE_HEIGHT
          )
          const overflow = await panel.evaluate((node) => node.scrollWidth - node.clientWidth)
          expect(overflow, `panel overflows at ${width}px ${theme} ${style}`).toBeLessThanOrEqual(0)
          await expect.poll(() => paintedColors(orcaPage)).toBeGreaterThan(8)
          await scene.screenshot({
            path: testInfo.outputPath(`team-scene-${style}-${width}-${theme}.png`)
          })
          await orcaPage.screenshot({
            path: testInfo.outputPath(`team-panel-scene-${style}-${width}-${theme}.png`)
          })
        }
      }
    }

    // The lead's Jev, on the same game.state call its mod polls with, and a real tool hook for the
    // lead's bubble. A new line is a new advisor bubble that fades in 6 s, so each width says its own
    // line (ORCA-1052). The host pushes a changed report to the panel, so the line shows well before
    // the panel's 20 s read; the wait below is shorter than that read so only the push meets it (ORCA-1120).
    await emitCodexHookStatus(endpoint, {
      paneKey: pane.paneKey,
      worktreeId,
      state: 'working',
      tool: 'exec_command'
    })
    const leadBubble = panel.locator('[data-scene-bubble="lead"]')
    const advisorBubble = panel.locator('[data-scene-bubble="advisor"]')
    const reportJev = (line: string) =>
      client.call('game.state', {
        worktreeId,
        terminalHandle: lead,
        paneKey: pane.paneKey,
        advisor: {
          version: 1,
          model: 'Opus 5.5',
          effort: 'high',
          line,
          pinned: { model: false, effort: false }
        }
      })
    testInfo.annotations.push({ type: 'team-scene-frames', description: await frameRate(orcaPage) })
    let said = 0
    // One new advisor line at one width and theme. ORCA-1139 criterion 8, lead decision A: beside an
    // asking member's tag, where only one bubble fits, the lead's stays and the advisor's whole line
    // shows in its card.
    const advisorStep = async (
      style: (typeof ADVISOR_STYLES)[number],
      width: number,
      theme: 'dark' | 'light',
      label: string
    ): Promise<void> => {
      await setTheme(orcaPage, theme)
      said += 1
      const line = `Keep this one small, step ${said}`
      await reportJev(line)
      // The advisor's card is the header mark now; its whole line is the mark's tooltip (ORCA-1652).
      const advisorTip = await hoverAdvisor(orcaPage)
      await expect(advisorTip).toContainText(line, { timeout: 5_000 })
      // Why no model line: V28's advisor row has none; Jev's sentence names the model (ORCA-1094).
      await expect(advisorTip).not.toContainText('Opus 5.5 · high')
      // Why the boxes: a tooltip clamps nothing, so its line is cut only where it leaves the tooltip.
      const tipLine = (): Promise<string> =>
        // Why not the role=tooltip copy: Radix repeats the content, visually hidden, for readers.
        advisorTip
          .locator('p:not([role="tooltip"] p)')
          .last()
          .evaluate((line) => {
            const box = line.getBoundingClientRect()
            const tip = line.closest('[data-slot="tooltip-content"]')!.getBoundingClientRect()
            const inside =
              box.left >= tip.left - 0.5 &&
              box.right <= tip.right + 0.5 &&
              box.bottom <= tip.bottom + 0.5
            const by = [tip.left - box.left, box.right - tip.right, box.bottom - tip.bottom]
            return inside
              ? (line.textContent ?? '')
              : `cut by ${by.map((one) => Math.round(one)).join('/')} px: ${line.textContent}`
          })
      await expect
        .poll(tipLine, {
          message: `the advisor's mark does not show its whole line at ${width}px ${style} ${theme}`
        })
        .toBe(line)
      await orcaPage.mouse.move(0, 0)
      await expect(advisorBubble).toHaveText(line)
      const asking = (await askerTag.count()) > 0
      let shown = await shownBubbles(orcaPage)
      if (asking) {
        // ORCA-1139 decision A, at any width: the lead stands by the asker on its rounds, so where
        // its bubble and the advisor's do not both fit beside the tag only the lead's shows; the
        // advisor's whole line is in its card row, as asserted above.
        await expect(leadBubble).toBeVisible()
        // Why the shown set, read each time: the advisor's bubble stays only where both fit.
        const besideTag = async (): Promise<string[]> =>
          bubblesOverTag(
            orcaPage,
            (await shownBubbles(orcaPage)).advisor ? ['advisor', 'lead'] : ['lead']
          )
        await expect
          .poll(besideTag, {
            message: `${style} bubbles over ORCA-14's tag at ${width}px ${theme}`
          })
          .toEqual([])
      } else {
        // Why polled: a walking lead re-lays the bubbles out, and the advisor's yields while both do not fit.
        await expect
          .poll(
            async () => {
              shown = await shownBubbles(orcaPage)
              return shown.advisor !== null
            },
            { message: `advisor bubble hidden at ${width}px ${style} ${label}` }
          )
          .toBe(true)
      }
      if (shown.advisor) {
        expect(
          boxesClash(shown.advisor, shown.lead),
          `lead and advisor bubbles clash at ${width}px ${style} ${label}`
        ).toBe(false)
      }
      await expect(leadBubble).toBeVisible()
      await expect
        .poll(() => linesOffBubble(orcaPage, 'lead'), {
          message: `the lead's ${style} bubble beside the advisor's does not hold its text at ${width}px ${label}`
        })
        .toEqual([])
      const overflow = await panel.evaluate((node) => node.scrollWidth - node.clientWidth)
      expect(overflow, `panel overflows at ${width}px ${style} ${label}`).toBeLessThanOrEqual(0)
      await scene.screenshot({
        path: testInfo.outputPath(`team-scene-advisor-${style}-${width}-${label}.png`)
      })
      await orcaPage.screenshot({
        path: testInfo.outputPath(`team-panel-advisor-${style}-${width}-${label}.png`)
      })
    }
    for (const style of ADVISOR_STYLES) {
      await writeSettings(orcaPage, {
        orchestratorGame: { panel: { style, diorama: false, quality: 'low' } }
      })
      await expect(sceneCanvasIn(panel.locator(`[data-team-scene="${style}"]`))).toBeVisible({
        timeout: 30_000
      })
      for (const width of WIDTHS) {
        await orcaPage.setViewportSize({ width, height: 900 })
        for (const theme of ['dark', 'light'] as const) {
          await advisorStep(style, width, theme, theme)
        }
        // The advisor's bubble fades in 6 real seconds, however slow the frames, and the lead's stays.
        await expect(advisorBubble).toBeHidden({ timeout: 10_000 })
        await expect(leadBubble).toBeVisible()
        await orcaPage.screenshot({
          path: testInfo.outputPath(`team-panel-advisor-${style}-${width}-faded.png`)
        })
      }
    }

    // ORCA-1129: the bubble is never cut. ORCA-1139: it names the step, so a long path shows its file name.
    await emitCodexHookStatus(endpoint, {
      paneKey: pane.paneKey,
      worktreeId,
      state: 'working',
      tool: 'exec_command',
      toolInput: { cmd: LONG_COMMAND }
    })
    for (const style of ADVISOR_STYLES) {
      await writeSettings(orcaPage, {
        orchestratorGame: { panel: { style, diorama: false, quality: 'low' } }
      })
      for (const width of WIDTHS) {
        await orcaPage.setViewportSize({ width, height: 900 })
        // Why 30 s: game.state names the new tool at the panel's next 20 s read.
        await expect(leadBubble).toHaveText('cat TeamSceneBubbles.tsx', { timeout: 30_000 })
        await expect(leadBubble).toBeVisible()
        const cut = await leadBubble
          .locator('span')
          .first()
          .evaluate((text) => text.scrollWidth - text.clientWidth)
        expect(cut, `the lead's bubble cuts its text at ${width}px ${style}`).toBeLessThanOrEqual(0)
        // Why poll: a new width lays the bubbles out again a frame later.
        await expect
          .poll(
            async () => {
              const bubble = (await shownBubbles(orcaPage)).lead
              const box = await scene.boundingBox()
              if (!bubble || !box) {
                return 'lead bubble or scene hidden'
              }
              // Why 1 px: the two boxes round subpixels apart.
              const inside =
                bubble.left >= box.x - 1 &&
                bubble.right <= box.x + box.width + 1 &&
                bubble.top >= box.y - 1 &&
                bubble.bottom <= box.y + box.height + 1
              return inside ? 'inside' : JSON.stringify({ bubble, box })
            },
            { message: `the lead's bubble leaves the scene at ${width}px ${style}` }
          )
          .toBe('inside')
        for (const theme of ['dark', 'light'] as const) {
          await setTheme(orcaPage, theme)
          await expect
            .poll(() => linesOffBubble(orcaPage, 'lead'), {
              message: `the lead's ${style} bubble does not hold its text at ${width}px ${theme}`
            })
            .toEqual([])
          await expect
            .poll(() => bubblesOverTag(orcaPage, ['lead']), {
              message: `the lead's ${style} bubble covers ORCA-14's tag at ${width}px ${theme}`
            })
            .toEqual([])
          await scene.screenshot({
            path: testInfo.outputPath(`team-scene-long-command-${style}-${width}-${theme}.png`)
          })
        }
      }
    }

    // Lead review of criterion 8, and ORCA-1150 decision A: a lead's line that needs a two-line cloud
    // may have no spot beside the tag on Pixel's 219 px stage; its bubble then clamps to one line and
    // the lead's card shows all of it, as the advisor's card does.
    const leadAsks = 'Waiting for you\nMerge #14 now?'
    const [leadTab] = pane.paneKey.split(':')
    const asks = await fetch(`http://127.0.0.1:${endpoint.port}/hook/claude`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Orca-Agent-Hook-Token': endpoint.token },
      body: JSON.stringify({
        paneKey: pane.paneKey,
        tabId: leadTab,
        worktreeId,
        env: endpoint.env,
        version: endpoint.version,
        payload: {
          hook_event_name: 'PermissionRequest',
          tool_name: 'AskUserQuestion',
          tool_input: {
            questions: [
              {
                question: 'Merge #14 now?',
                header: 'Merge',
                multiSelect: false,
                options: [{ label: 'Yes' }, { label: 'No' }]
              }
            ]
          }
        }
      })
    })
    expect(asks.status).toBe(204)
    await writeSettings(orcaPage, { orchestratorGame: { panel: { style: 'pixel' } } })
    await orcaPage.setViewportSize({ width: 320, height: 900 })
    await expect(leadBubble).toHaveText(leadAsks, { timeout: 30_000 })
    const leadCard = panel.locator('[data-agent-home-header]')
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(orcaPage, theme)
      // Why by the bubble's state: a walking lead can leave room for both lines, and then the card needs none.
      await expect
        .poll(
          async () =>
            (await leadBubble.getAttribute('data-scene-clamped')) === null
              ? (await linesOffBubble(orcaPage, 'lead')).join('; ') || leadAsks
              : cardLine(leadCard, '[data-agent-home-line]'),
          {
            message: `the lead's whole line shows in neither its bubble nor its card at 320px pixel ${theme}`
          }
        )
        .toBe(leadAsks)
      expect(
        await bubblesOverTag(orcaPage, ['lead'], 1500),
        // Why not the clamp itself: where the walking lead leaves room, two lines fit and none is needed.
        `the lead's pixel bubble beside ORCA-14's tag at 320px ${theme}`
      ).toEqual([])
      await scene.screenshot({
        path: testInfo.outputPath(`team-scene-lead-line-in-card-pixel-320-${theme}.png`)
      })
      await orcaPage.screenshot({
        path: testInfo.outputPath(`team-panel-lead-line-in-card-pixel-320-${theme}.png`)
      })
    }

    // Lead decision A, condition 2: once the question is answered there is room again, and Pixel
    // shows the advisor's bubble beside the lead's at 390 and 320.
    await emitCodexHookStatus(endpoint, {
      paneKey: pane.paneKey,
      worktreeId,
      state: 'working',
      tool: 'exec_command'
    })
    await client.call('game.ownerAnswer', {
      worktreeId,
      terminalHandle: lead,
      id: asked.result.question.id,
      option: 1
    })
    await writeSettings(orcaPage, { orchestratorGame: { panel: { style: 'pixel' } } })
    await expect(askerTag).toHaveCount(0, { timeout: 30_000 })
    for (const width of [390, 320]) {
      await orcaPage.setViewportSize({ width, height: 900 })
      await expect(leadBubble).toHaveText('Exec command', { timeout: 30_000 })
      for (const theme of ['dark', 'light'] as const) {
        await advisorStep('pixel', width, theme, `${theme}-no-question`)
      }
      await expect(advisorBubble).toBeHidden({ timeout: 10_000 })
    }

    // A member opened from its Home gets its native header while the lead Home's scene keeps drawing.
    await orcaPage.setViewportSize({ width: 1440, height: 900 })
    const asker = await openMemberHome(orcaPage, { text: 'ORCA-14' })
    await asker
      .locator('[data-agent-home-header]')
      .getByRole('button', { name: /^Open (.+'s )?terminal$/ })
      .click()
    await asker.locator('[data-agent-home-back]').click()
    await expect(panel).toHaveAttribute('data-agent-home-role', 'lead')
    const askerTab = members[1].paneKey.split(':')[0]
    const header = orcaPage.locator(
      `[data-terminal-overlay-tab-id="${askerTab}"] [data-team-member-header]`
    )
    await expect(header).toBeVisible({ timeout: 30_000 })
    await expect(sceneCanvasIn(scene)).toBeVisible()
    await expect.poll(() => paintedColors(orcaPage)).toBeGreaterThan(8)
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(orcaPage, theme)
      await orcaPage.screenshot({
        path: testInfo.outputPath(`team-scene-with-member-header-en-1440-${theme}.png`)
      })
    }

    // A style set only in the project's orca.yaml draws once the panel opens again (ORCA-1050).
    const repoPath = await orcaPage.evaluate((id) => {
      const state = window.__store!.getState()
      const repoId = state.getKnownWorktreeById(id)?.repoId
      return state.repos.find((repo) => repo.id === repoId)?.path ?? ''
    }, worktreeId)
    expect(repoPath, 'the active worktree has a project').not.toBe('')
    projectYaml = path.join(repoPath, 'orca.yaml')
    writeFileSync(projectYaml, 'orchestratorGame:\n  panel:\n    style: figures\n')
    await writeSettings(orcaPage, { orchestratorGame: {}, orchestratorGameProjects: {} })
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))
    await expect(panel).toBeHidden()
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(true))
    await expect(sceneCanvasIn(panel.locator('[data-team-scene="figures"]'))).toBeVisible({
      timeout: 30_000
    })
    await expect(header).toBeVisible()
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(orcaPage, theme)
      await scene.screenshot({
        path: testInfo.outputPath(`team-scene-orca-yaml-figures-en-1440-${theme}.png`)
      })
    }
  } finally {
    agent.dispose()
    // Why: the seeded repo is shared by the worker; this orca.yaml must not reach the next spec.
    if (projectYaml) {
      rmSync(projectYaml, { force: true })
    }
  }
})

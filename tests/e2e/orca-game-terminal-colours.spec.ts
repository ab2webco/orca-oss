import { rm, writeFile } from 'node:fs/promises'
import { PNG } from 'pngjs'
import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { expect, test } from './helpers/orca-app'
import { waitForSessionReady } from './helpers/store'
import { claudeVersionOk, screenRows, startGameBand } from './helpers/orchestrator-game-band'
import { startMessagesApi } from './helpers/showcase-messages-api'
import { ClaudeAgentTeamsService } from '../../src/main/runtime/claude-agent-teams-service'

// ORCA-1140: the agent terminal's heading, rule, time, question heading and live line draw
// prototype V30's colours in dark and the panel's light tokens in light, in a lead pane (Orca's
// Agent Teams env, under its tmux shim) and a member pane alike, measured on rendered pixels.
const ANSWER = 'The tests pass and the build is green.'
const ASK = 'Everything is ready to publish.\n\nShall I open the PR?'

type Look = 'dark' | 'light'
type Role = 'lead' | 'member'

// V30's values in dark; main.css's light tokens (--foreground, --muted-foreground, Needs you 80%
// over the text, --destructive, --status-success) in light. A rule is its heading's colour
// at .28 over the pane, as V30 draws a translucent line; light has none, since xterm's 4.5:1 floor
// on a light pane darkens any line that pale.
type Part = 'head' | 'dim' | 'ask' | 'waiting' | 'done'
const EXPECTED: Record<Look, Record<Part, string> & { rule?: string; askRule?: string }> = {
  dark: {
    head: '#e6e8ec',
    rule: '#5a5d64',
    dim: '#8b93a1',
    ask: '#ffb7b8',
    askRule: '#614f55',
    waiting: '#ff6568',
    done: '#8fce8f'
  },
  light: {
    head: '#0a0a0a',
    dim: '#737373',
    ask: '#b80212',
    waiting: '#e40014',
    done: '#15803d'
  }
}
// Why a tolerance: glyph edges are blended with the background, and xterm's contrast floor nudges.
const TOLERANCE = 40

const NAMES: Record<Role, string> = { lead: 'Elaine', member: 'Castillo' }

const stateOf = (role: Role, look: Look) => ({
  config: { mode: 'on', hud: true, rewards: true, render: 'hd', scene: 'quest' },
  warnings: [],
  worktree: {
    id: 'demo-wt-1140',
    path: '/work/lumen-1140',
    branch: 'main',
    displayName: role === 'member' ? 'Castillo · LUM-1140 Terminal colours' : 'main'
  },
  agents: [
    {
      paneKey: 'demo-lead',
      displayName: 'main',
      agentType: 'claude',
      state: 'working',
      toolName: null,
      isLeader: true
    }
  ],
  review: null,
  workItem: null,
  extensions: { scenes: [] },
  links: [],
  activity: null,
  lead: { autostart: false, cap: 4 },
  role,
  locale: 'en',
  appearance: look,
  leadName: NAMES.lead
})

// The env Orca gives a lead's Agent Teams pane: TMUX is its shim, which Claude Code reads as tmux.
function leadPaneEnv(): Record<string, string> {
  const { env } = new ClaudeAgentTeamsService().createLaunchEnv({
    leaderHandle: 'e2e-lead',
    baseEnv: {},
    shimDir: '/nonexistent',
    shimBin: null
  })
  const { TMUX, TMUX_PANE, TERM, COLORTERM, CLAUDE_CODE_TMUX_TRUECOLOR } = env
  return Object.fromEntries(
    Object.entries({ TMUX, TMUX_PANE, TERM, COLORTERM, CLAUDE_CODE_TMUX_TRUECOLOR }).filter(
      (entry): entry is [string, string] => entry[1] !== undefined
    )
  )
}

async function setWindowWidth(app: ElectronApplication, page: Page, width: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => {
    const window_ = BrowserWindow.getAllWindows()[0]
    window_?.setMinimumSize(320, 400)
    window_?.setSize(size, 900)
  }, width)
  await expect.poll(async () => page.evaluate(() => window.innerWidth)).toBe(width)
}

type Cells = { left: number; top: number; width: number; height: number; isRgb: boolean }

/** The screen box of `needle`'s cells (or its struck cells) on the last row holding it. */
async function cellsOf(page: Page, needle: string, struck = false): Promise<Cells | null> {
  return page.evaluate(
    ([text, isStruck]) => {
      for (const manager of window.__paneManagers?.values() ?? []) {
        const pane = manager.getActivePane?.()
        const screen = pane?.container.querySelector<HTMLElement>('.xterm-screen')
        if (!pane || !screen) {
          continue
        }
        const terminal = pane.terminal
        const buffer = terminal.buffer.active
        const rect = screen.getBoundingClientRect()
        const cellWidth = rect.width / terminal.cols
        const cellHeight = rect.height / terminal.rows
        for (let row = terminal.rows - 1; row >= 0; row--) {
          const line = buffer.getLine(buffer.viewportY + row)
          const at = line?.translateToString(true).indexOf(text) ?? -1
          if (!line || at === -1) {
            continue
          }
          // Why past leading spaces: they only anchor the match, and the first can be a struck rule
          // cell, whose solid line outnumbers subpixel-fringed glyph pixels on Linux (ORCA-1148).
          let first = at + text.length - text.trimStart().length
          let last = at + text.length - 1
          if (isStruck) {
            const columns = Array.from({ length: line.length }, (_, x) => x).filter(
              (x) => x > at && line.getCell(x)?.isStrikethrough()
            )
            if (columns.length === 0) {
              return null
            }
            first = columns[0]!
            last = columns.at(-1)!
          }
          return {
            left: rect.left + first * cellWidth,
            top: rect.top + row * cellHeight,
            width: (last - first + 1) * cellWidth,
            height: cellHeight,
            isRgb: line.getCell(first)?.isFgRGB() === true
          }
        }
      }
      return null
    },
    [needle, struck] as const
  )
}

const hexOf = (rgb: readonly number[]): string =>
  `#${rgb.map((one) => one.toString(16).padStart(2, '0')).join('')}`

const distanceOf = (a: string, b: string): number =>
  Math.max(
    ...[1, 3, 5].map((at) =>
      Math.abs(Number.parseInt(a.slice(at, at + 2), 16) - Number.parseInt(b.slice(at, at + 2), 16))
    )
  )

// Why a line's peak: its 1 px stroke is flanked by half-covered rows, which outnumber it.
/** The colour drawn most in a box past the glyphs' blended edges; for a line, its strongest pixel. */
async function drawnColourOf(page: Page, box: Cells, isLine: boolean): Promise<string> {
  const png = PNG.sync.read(
    await page.screenshot({
      clip: { x: box.left, y: box.top, width: box.width, height: box.height },
      animations: 'disabled'
    })
  )
  const counts = new Map<string, number>()
  for (let at = 0; at < png.data.length; at += 4) {
    const hex = hexOf([png.data[at]!, png.data[at + 1]!, png.data[at + 2]!])
    counts.set(hex, (counts.get(hex) ?? 0) + 1)
  }
  const ranked = [...counts].sort((a, b) => b[1] - a[1])
  const background = ranked[0]![0]
  const sum = (hex: string) =>
    [1, 3, 5].reduce((total, at) => total + Number.parseInt(hex.slice(at, at + 2), 16), 0)
  if (isLine) {
    return ranked.reduce(
      (peak, [hex]) => (distanceOf(hex, background) > distanceOf(peak, background) ? hex : peak),
      background
    )
  }
  return ranked.find(([hex]) => Math.abs(sum(hex) - sum(background)) > 60)?.[0] ?? background
}

const rowsOf = async (page: Page): Promise<string[]> =>
  (await screenRows(page)).map((row) => row.replace(/^⏺ /, '● '))

/** Waits for the screen to stop changing: a resize redraws the transcript for a while. */
async function steadyRows(page: Page): Promise<string[]> {
  let before = ''
  let rows: string[] = []
  await expect
    .poll(
      async () => {
        rows = await rowsOf(page)
        const now = rows.join('\n')
        const isSteady = now === before
        before = now
        return isSteady
      },
      { timeout: 20_000, intervals: [700] }
    )
    .toBe(true)
  return rows
}

/** Words cut across two rows: a row ending in a word's head and the next starting with its tail. */
function brokenWordsOf(rows: readonly string[], words: readonly string[]): string[] {
  return words.flatMap((word) =>
    rows.slice(0, -1).flatMap((row, at) => {
      const next = rows[at + 1]!.trimStart()
      return Array.from({ length: word.length - 1 }, (_, cut) => cut + 1)
        .filter((cut) => row.endsWith(word.slice(0, cut)) && next.startsWith(word.slice(cut)))
        .map(() => `${row} / ${next}`)
    })
  )
}

async function ask(page: Page, prompt: string, isDone: (rows: string[]) => boolean): Promise<void> {
  await page.keyboard.type(prompt)
  await expect
    .poll(
      async () => {
        const isAnswered = isDone(await rowsOf(page))
        if (!isAnswered) {
          await page.keyboard.press('Enter')
        }
        return isAnswered
      },
      { timeout: 60_000, intervals: [3_000], message: `no reply to "${prompt}"` }
    )
    .toBe(true)
}

const CASES: { role: Role; look: Look }[] = [
  { role: 'lead', look: 'dark' },
  { role: 'member', look: 'dark' },
  { role: 'lead', look: 'light' },
  { role: 'member', look: 'light' }
]

test.skip(!claudeVersionOk(), 'needs Claude Code 2.1.287 or newer on PATH')

for (const one of CASES) {
  const label = `${one.role}-${one.look}`
  test(`the agent terminal draws its format in the expected colours (${label})`, async ({
    electronApp,
    orcaPage,
    testRepoPath
  }, testInfo) => {
    test.setTimeout(300_000)
    const name = NAMES[one.role]
    const expected = EXPECTED[one.look]
    const api = await startMessagesApi([
      { match: /How is the build/, text: ANSWER },
      { match: /What now/, text: ASK }
    ])
    await waitForSessionReady(orcaPage)
    await setWindowWidth(electronApp, orcaPage, 1440)
    const band = await startGameBand(orcaPage, testRepoPath, {
      state: stateOf(one.role, one.look),
      theme: one.look,
      locale: 'en',
      showcase: { apiUrl: api.url },
      pluginDir: process.env.ORCA_E2E_ORCA_GAME_DIR || undefined,
      ...(one.role === 'member' ? { role: 'member' as const } : { env: leadPaneEnv() })
    })
    const shoot = (shot: string) =>
      orcaPage.screenshot({ path: testInfo.outputPath(`${label}-${shot}.png`) })
    const drawn: Record<string, string> = {}
    const check = async (element: string, needle: string, colour?: string, struck = false) => {
      const box = await cellsOf(orcaPage, needle, struck)
      expect(box, `no "${needle}" on screen for ${element}`).not.toBeNull()
      expect(box!.isRgb, `${element} is not drawn in truecolor`).toBe(true)
      drawn[element] = await drawnColourOf(orcaPage, box!, struck)
      if (colour === undefined) {
        return
      }
      expect(
        distanceOf(drawn[element]!, colour),
        `${element} drew ${drawn[element]}, expected about ${colour}`
      ).toBeLessThanOrEqual(TOLERANCE)
    }
    try {
      await expect
        .poll(() => rowsOf(orcaPage), { timeout: 60_000 })
        .toContainEqual(expect.stringMatching(/❯|>/))
      await ask(orcaPage, 'How is the build?', (rows) =>
        rows.some((row) => row.startsWith(`✓ ${name} Done`))
      )
      await shoot('done-1440')
      await check('live done', `✓ ${name}`, expected.done)
      await check('heading', `${name} · working`, expected.head)
      await check('heading rule', `${name} · working`, expected.rule, true)
      await ask(orcaPage, 'What now?', (rows) =>
        rows.some((row) => row.startsWith(`◆ ${name} Waiting on you`))
      )
      await shoot('waiting-1440')
      await check('question heading', `${name} · asks you`, expected.ask)
      await check('question rule', `${name} · asks you`, expected.askRule, true)
      // In both looks the question's rule takes its pink and the working rule stays neutral.
      const cast = (hex: string) =>
        Number.parseInt(hex.slice(1, 3), 16) - Number.parseInt(hex.slice(3, 5), 16)
      expect(cast(drawn['question rule']!), JSON.stringify(drawn)).toBeGreaterThanOrEqual(
        cast(drawn['heading rule']!) + 10
      )
      await check('live waiting', `◆ ${name}`, expected.waiting)
      await check('live verb', 'Waiting on you', expected.dim)
      const heading = (await rowsOf(orcaPage)).find((row) => row.startsWith(`${name} · asks you`))
      const time = /(\d+:\d\d)$/.exec(heading ?? '')?.[1]
      expect(time, `the question heading has no time: ${heading}`).toBeDefined()
      await check('heading time', `  ${time!}`, expected.dim)

      // At 390 with the sidebar open the pane is a few columns, and no row may break a word.
      await setWindowWidth(electronApp, orcaPage, 390)
      await orcaPage.evaluate(() => window.__store!.getState().setSidebarOpen(true))
      const narrow = await steadyRows(orcaPage)
      await shoot('waiting-390')
      expect(
        narrow.some((row) => row.startsWith(name.slice(0, 2))),
        narrow.join('\n')
      ).toBe(true)
      expect(brokenWordsOf(narrow, [name, 'asks', 'working', 'Waiting'])).toEqual([])
    } finally {
      await writeFile(testInfo.outputPath(`${label}-drawn.json`), JSON.stringify(drawn, null, 2))
      await api.close()
      await rm(band.root, { recursive: true, force: true })
    }
  })
}

// ORCA-1182 Proposal A: each state in the person's status colours, at the agent pane's min width,
// its default and its max (both sidebars closed). Min is the right sidebar dragged to its widest,
// which leaves 320 px beside it; with the left sidebar open too it would float over the pane instead.
const PURPLE = { dark: { attention: '#c084fc' }, light: { attention: '#7e22ce' } }
type Colours = 'default' | 'purple'
type StateRole = 'working' | 'waiting' | 'ask'
const STATE_EXPECTED: Record<Colours, Record<Look, Record<StateRole, string>>> = {
  default: {
    dark: { working: '#4fc3f7', waiting: '#ff6568', ask: '#ffb7b8' },
    light: { working: '#0369a1', waiting: '#e40014', ask: '#b80212' }
  },
  purple: {
    dark: { working: '#4fc3f7', waiting: '#c084fc', ask: '#d5bbf3' },
    light: { working: '#0369a1', waiting: '#7e22ce', ask: '#671da7' }
  }
}
const WIDTHS = ['min', 'default', 'max'] as const
type Layout = { sidebarOpen: boolean; rightOpen: boolean; rightWidth: number }

async function setPaneWidth(page: Page, width: (typeof WIDTHS)[number], start: Layout) {
  await page.evaluate(
    ([at, layout]) => {
      const store = window.__store!.getState()
      store.setSidebarOpen(at === 'default' && layout.sidebarOpen)
      store.setRightSidebarOpen(at === 'min' || (at === 'default' && layout.rightOpen))
      store.setRightSidebarWidth(at === 'min' ? 4000 : layout.rightWidth)
    },
    [width, start] as const
  )
}

const paneWidthOf = (page: Page): Promise<number> =>
  page.evaluate(() => {
    for (const manager of window.__paneManagers?.values() ?? []) {
      const screen = manager.getActivePane?.()?.container.querySelector('.xterm-screen')
      if (screen) {
        return Math.round(screen.getBoundingClientRect().width)
      }
    }
    return 0
  })

/** Polls until `needle`'s first `cells` cells draw about `colour`, as a resize redraws a while. */
async function expectDrawn(page: Page, needle: string, colour: string, cells = needle.length) {
  let drawn = 'nothing'
  const polled = expect
    .poll(
      async () => {
        const box = await cellsOf(page, needle)
        if (box === null || !box.isRgb) {
          drawn = box === null ? 'nothing' : 'no truecolor'
          return Number.POSITIVE_INFINITY
        }
        const shown = { ...box, width: (box.width * cells) / needle.length }
        drawn = await drawnColourOf(page, shown, false)
        return distanceOf(drawn, colour)
      },
      { timeout: 20_000 }
    )
    .toBeLessThanOrEqual(TOLERANCE)
  await polled.catch(() => {
    throw new Error(`"${needle}" drew ${drawn}, expected about ${colour}`)
  })
}

for (const look of ['dark', 'light'] as const) {
  for (const colours of ['default', 'purple'] as const) {
    const label = `${look}-${colours}`
    test(`the agent terminal draws each state in the status colours at min, default and max pane width (${label})`, async ({
      electronApp,
      orcaPage,
      testRepoPath
    }, testInfo) => {
      test.setTimeout(300_000)
      const name = NAMES.member
      const expected = STATE_EXPECTED[colours][look]
      const api = await startMessagesApi([
        { match: /What now/, text: ASK },
        { match: /Keep going/, text: 'On it.', holdOpen: true }
      ])
      await waitForSessionReady(orcaPage)
      await setWindowWidth(electronApp, orcaPage, 1440)
      const start = await orcaPage.evaluate(() => {
        const store = window.__store!.getState()
        return {
          sidebarOpen: store.sidebarOpen,
          rightOpen: store.rightSidebarOpen,
          rightWidth: store.rightSidebarWidth
        }
      })
      const state = stateOf('member', look)
      const band = await startGameBand(orcaPage, testRepoPath, {
        state: colours === 'purple' ? { ...state, statusColors: PURPLE } : state,
        theme: look,
        locale: 'en',
        showcase: { apiUrl: api.url },
        pluginDir: process.env.ORCA_E2E_ORCA_GAME_DIR || undefined,
        role: 'member'
      })
      const panes: Record<string, number> = {}
      const sweep = async (shown: string, check: () => Promise<void>) => {
        for (const width of WIDTHS) {
          await setPaneWidth(orcaPage, width, start)
          await check()
          panes[`${shown}-${width}`] = await paneWidthOf(orcaPage)
          await orcaPage.screenshot({
            path: testInfo.outputPath(`agent-terminal-${shown}-${width}-${label}.png`)
          })
        }
      }
      try {
        await expect
          .poll(() => rowsOf(orcaPage), { timeout: 60_000 })
          .toContainEqual(expect.stringMatching(/❯|>/))
        await ask(orcaPage, 'What now?', (rows) =>
          rows.some((row) => row.startsWith(`◆ ${name} Waiting on you`))
        )
        await sweep('waiting', async () => {
          await expectDrawn(orcaPage, `◆ ${name}`, expected.waiting)
          await expectDrawn(orcaPage, `${name} · asks you`, expected.ask)
        })
        await ask(orcaPage, 'Keep going', (rows) =>
          rows.some((row) => row.includes(`${name} Working`))
        )
        await sweep('working', () =>
          expectDrawn(orcaPage, `${name} Working`, expected.working, name.length)
        )
        expect(panes['working-min']!, JSON.stringify(panes)).toBeLessThan(panes['working-default']!)
        expect(panes['working-default']!, JSON.stringify(panes)).toBeLessThan(panes['working-max']!)
      } finally {
        await writeFile(testInfo.outputPath(`${label}-panes.json`), JSON.stringify(panes, null, 2))
        await api.close()
        await rm(band.root, { recursive: true, force: true })
      }
    })
  }
}

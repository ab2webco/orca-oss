import type { ElectronApplication, Page, TestInfo } from '@stablyai/playwright-test'
import { seededReview } from './game-state-renderer-seed'
import { setTheme, THEMES } from './settings-window'

// Why these: the left sidebar's own MIN_WIDTH, default and MAX_WIDTH (sidebar/index.tsx, ui.ts).
export const PANEL_WIDTHS = [220, 280, 500] as const
// Why gated: every width and theme is evidence for the owner, too slow for each CI run.
export const CAPTURE = process.env.ORCA_E2E_CAPTURE === '1'

/** What the renderer's game.state read gets on top of the real one, or instead of it. */
export type TeamSidebarSeed = {
  agents: Record<string, unknown>[]
  project: Record<string, unknown> | null
  /** The read fails, as a host that cannot answer would. */
  fail?: boolean
  /** The read answers this late, so its loading state can be seen. */
  delayMs?: number
  /** A PR for real members, keyed by text in their display name: E2E reaches no PR provider. */
  memberReviews?: Record<string, Record<string, unknown>>
}

type RuntimeCall = (event: unknown, args: { method: string }) => Promise<unknown>
type SeedBox = { __teamSidebarSeed?: TeamSidebarSeed }

/**
 * One wrapper over the renderer's game.state whose seed each step swaps, instead of stacking
 * wrappers. Why the renderer's IPC: members on other hosts and the merge queue come from hosts and
 * providers no E2E run reaches.
 */
export async function installTeamSidebarSeed(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    const box = globalThis as unknown as SeedBox
    box.__teamSidebarSeed = { agents: [], project: null }
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, RuntimeCall> })
      ._invokeHandlers
    const real = handlers.get('runtime:call')!
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: { method: string }) => {
      const seed = box.__teamSidebarSeed
      if (args.method === 'game.state' && seed?.delayMs) {
        await new Promise((resolve) => setTimeout(resolve, seed.delayMs))
      }
      if (args.method === 'game.state' && seed?.fail) {
        throw new Error('The host did not answer the game.state read.')
      }
      const response = (await real(event, args)) as {
        result?: { agents?: unknown[]; project?: unknown }
      }
      if (args.method === 'game.state' && response?.result?.agents && seed) {
        const reviews = Object.entries(seed.memberReviews ?? {})
        const real = (response.result.agents as { displayName?: string }[]).map((agent) => {
          const match = reviews.find(([text]) => agent.displayName?.includes(text))
          return match ? { ...agent, review: match[1] } : agent
        })
        response.result.agents = [...real, ...seed.agents]
        if (seed.project) {
          response.result.project = seed.project
        }
      }
      return response
    })
  })
}

export async function setTeamSidebarSeed(
  app: ElectronApplication,
  seed: TeamSidebarSeed
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, next) => {
    ;(globalThis as unknown as SeedBox).__teamSidebarSeed = next
    // Why: the panel re-reads game.state on this event at once, instead of at its next 20 s poll.
    BrowserWindow.getAllWindows().forEach((w) => w.webContents.send('runtime:gameAdvisorChanged'))
  }, seed)
}

const remote = (host: string, stateKnown = true) => ({
  remote: { host, environmentId: `env-${host}`, stateKnown }
})

export function seededMember(
  key: string,
  displayName: string,
  extra: Record<string, unknown> = {}
) {
  return {
    paneKey: `seed:${key}`,
    displayName,
    agentType: 'claude',
    state: 'working',
    toolName: null,
    isLeader: false,
    isMember: true,
    ...extra
  }
}

export const ONE_MEMBER = [seededMember('1142', 'Biscuit · ORCA-1142')]

export const SMALL_TEAM = [
  seededMember('1142', 'Biscuit · ORCA-1142', {
    // Why a real title: the seeded "PR 923" read beside "#923" as the number twice.
    review: { ...seededReview(923, 'open', 'success'), title: 'Guard the sidebar against repeats' }
  }),
  seededMember('1141', 'Nibbles · ORCA-1141', { ...remote('imac'), state: 'waiting' }),
  seededMember('1600', 'Pebble · ORCA-1600', { ...remote('m1', false), state: 'done' })
]

export const LONG_NAME = 'Bartholomew-Maximilian-Fitzgerald'

/** Twelve members on four hosts; every third carries a long character name. */
export const FULL_TEAM = Array.from({ length: 12 }, (_, index) => {
  const id = 1700 + index
  const host = [{}, remote('imac'), remote('koombea'), remote('m1')][index % 4]!
  const name = index % 3 === 0 ? `${LONG_NAME}${index}` : `Member${index}`
  return seededMember(`${id}`, `${name} · ORCA-${id}`, {
    ...host,
    ...(index % 2 === 0 ? { review: seededReview(900 + index, 'open', 'pending') } : {})
  })
})

const queueEntry = (id: number, title: string, position: number, state: string) => ({
  id: `#${id}`,
  title,
  url: `https://github.com/example/repo/pull/${id}`,
  position,
  state,
  since: Date.now()
})

export const QUEUE = {
  reviews: null,
  todo: null,
  queue: {
    provider: 'github',
    entries: [
      queueEntry(951, 'Launch E2E waits', 1, 'checks'),
      queueEntry(952, 'Keep the reflow column', 2, 'waiting')
    ]
  }
}

/** The rail and the sidebar panel together, at each panel width and theme. */
export async function capturePanel(page: Page, name: string, testInfo: TestInfo): Promise<void> {
  if (!CAPTURE) {
    return
  }
  // Why: a closed menu hands focus back to its trigger, whose tooltip would sit in every frame.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.mouse.move(1200, 600)
  for (const width of PANEL_WIDTHS) {
    await page.evaluate((w) => window.__store!.getState().setSidebarWidth(w), width)
    for (const theme of THEMES) {
      await setTheme(page, theme)
      const rail = (await page.locator('[data-team-sidebar-rail]').boundingBox())!
      const panel = (await page.locator('[data-worktree-sidebar-root]').boundingBox())!
      await page.screenshot({
        animations: 'disabled',
        clip: {
          x: rail.x,
          y: panel.y,
          width: panel.x + panel.width - rail.x,
          height: panel.height
        },
        path: testInfo.outputPath(`${name}-${width}-${theme}.png`)
      })
    }
  }
  await page.evaluate(() => window.__store!.getState().setSidebarWidth(280))
}

export async function captureWindow(page: Page, name: string, testInfo: TestInfo): Promise<void> {
  if (!CAPTURE) {
    return
  }
  for (const theme of THEMES) {
    await setTheme(page, theme)
    await page.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath(`${name}-${theme}.png`)
    })
  }
}

/** The widths the owner reads the list's heading, search and filters at (ORCA-1783). */
export const PROJECTS_HEADER_WIDTHS = [280, 340, 420] as const

/** The one list's heading, filters, team block and first workspaces, at each width and theme. */
export async function captureProjectsHeader(
  page: Page,
  name: string,
  testInfo: TestInfo
): Promise<void> {
  if (!CAPTURE) {
    return
  }
  await page.mouse.move(1200, 600)
  for (const width of PROJECTS_HEADER_WIDTHS) {
    await page.evaluate((w) => window.__store!.getState().setSidebarWidth(w), width)
    for (const theme of THEMES) {
      await setTheme(page, theme)
      const panel = (await page.locator('[data-worktree-sidebar-root]').boundingBox())!
      const team = await page.locator('[data-workspaces-team]').boundingBox()
      const top = team ? team.y + team.height : panel.y + 120
      await page.screenshot({
        animations: 'disabled',
        clip: {
          x: panel.x,
          y: panel.y,
          width: panel.width,
          height: Math.min(panel.height, top - panel.y + 160)
        },
        path: testInfo.outputPath(`${name}-${width}-${theme}.png`)
      })
    }
  }
  await page.evaluate(() => window.__store!.getState().setSidebarWidth(280))
}

/** The right sidebar's min, default and max widths; 4000 asks for the most the window allows. */
export const RIGHT_PANEL_WIDTHS = [
  { label: 'min', width: 220 },
  { label: 'default', width: 280 },
  { label: 'max', width: 4000 }
] as const

/** The right sidebar alone, at its min, default and max width and in each theme. */
export async function captureRightPanel(
  page: Page,
  name: string,
  testInfo: TestInfo
): Promise<void> {
  if (!CAPTURE) {
    return
  }
  await page.mouse.move(10, 600)
  const before = await page.evaluate(() => window.__store!.getState().rightSidebarWidth)
  for (const { label, width } of RIGHT_PANEL_WIDTHS) {
    await page.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), width)
    for (const theme of THEMES) {
      await setTheme(page, theme)
      const box = (await page.locator('[data-right-sidebar-root]').boundingBox())!
      await page.screenshot({
        animations: 'disabled',
        clip: box,
        path: testInfo.outputPath(`${name}-right-${label}-${theme}.png`)
      })
    }
  }
  await page.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), before)
}

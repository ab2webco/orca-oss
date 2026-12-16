/**
 * A paired runtime host that exists only in this window and in main's IPC: its project, its lead,
 * the lead's member counts, its open owner question and its Team thread. Nothing connects anywhere.
 * Why not a second app: the screens that show a lead on another host need only that host's answers.
 */
import type { ElectronApplication, Page } from '@stablyai/playwright-test'

export type FakeHostLead = {
  handle: string
  paneKey: string
  worktreeId: string
  project: string
  label: string
  since: string
}

export type FakeHostState = {
  environmentId: string
  /** null: game.leads fails, as a host that stopped answering does. */
  leads: FakeHostLead[] | null
  teams: { handle: string; paneKey: string; members: number; working: number; waiting: number }[]
  questions: {
    repoId: string
    repoName: string
    worktreeId: string | null
    questions: Record<string, unknown>[]
  }[]
  /** Team thread posts by worktree id, as game.inboxThreads returns them. */
  posts: Record<string, Record<string, unknown>[]>
}

type EnvCall = (
  event: unknown,
  args: { selector: string; method: string; params?: unknown }
) => Promise<unknown>
type FakeBox = { __fakePairedHost?: FakeHostState; __fakePairedHostPosts?: unknown[] }

/** Answers the fake host's calls in main; every other environment still reaches its real handler. */
export async function installFakePairedLeadHost(
  app: ElectronApplication,
  state: FakeHostState
): Promise<void> {
  await app.evaluate(({ ipcMain }, initial) => {
    const box = globalThis as unknown as FakeBox
    box.__fakePairedHost = initial
    box.__fakePairedHostPosts = []
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, unknown> })
      ._invokeHandlers
    const runtimeCall = handlers.get('runtime:call') as (
      event: unknown,
      args: { method: string }
    ) => Promise<unknown>
    const real = handlers.get('runtimeEnvironments:call') as EnvCall
    ipcMain.removeHandler('runtimeEnvironments:call')
    ipcMain.handle('runtimeEnvironments:call', async (event, args: Parameters<EnvCall>[1]) => {
      const host = box.__fakePairedHost
      if (!host || args.selector !== host.environmentId) {
        return real(event, args)
      }
      const ok = (result: unknown) => ({ id: 'fake', ok: true, result })
      const fail = (message: string) => ({
        id: 'fake',
        ok: false,
        error: { code: 'unavailable', message }
      })
      switch (args.method) {
        // Why the local status: the window checks a host's protocol before any other call.
        case 'status.get':
          return runtimeCall(event, { method: 'status.get' })
        case 'game.leads':
          return host.leads
            ? ok({ leads: host.leads, restoring: [] })
            : fail('The host did not answer.')
        case 'game.leadTeams':
          return ok({ teams: host.teams })
        case 'game.ownerQuestionsAll':
          return ok({ projects: host.questions })
        case 'game.inboxThreads': {
          const worktreeId = (args.params as { worktreeId?: string } | undefined)?.worktreeId ?? ''
          return ok({ threads: [], team: { posts: host.posts[worktreeId] ?? [] } })
        }
        case 'game.ownerPost':
          box.__fakePairedHostPosts!.push(args.params)
          return ok({ posted: true })
        default:
          return fail(`The fake host does not answer ${args.method}.`)
      }
    })
  }, state)
}

export async function setFakePairedLeadHost(
  app: ElectronApplication,
  patch: Partial<FakeHostState>
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, next) => {
    const box = globalThis as unknown as FakeBox
    box.__fakePairedHost = { ...box.__fakePairedHost!, ...next }
    BrowserWindow.getAllWindows().forEach((w) => w.webContents.send('runtime:gameAdvisorChanged'))
  }, patch)
}

/** What the window posted to the fake host's Team thread. */
export async function fakePairedHostPosts(app: ElectronApplication): Promise<unknown[]> {
  return app.evaluate(() => (globalThis as unknown as FakeBox).__fakePairedHostPosts ?? [])
}

/**
 * The host's project in this window: a repo on the host and one workspace, its environment named
 * and reachable, so the sidebar reads the host's leads and its questions.
 */
export async function seedFakePairedHostProject(
  page: Page,
  host: {
    environmentId: string
    name: string
    repoId: string
    repoName: string
    worktreeId: string
  }
): Promise<void> {
  await page.evaluate((input) => {
    const store = window.__store!
    const state = store.getState()
    const sourceRepo = state.repos[0]!
    const sourceWorktree = (state.worktreesByRepo[sourceRepo.id] ?? [])[0]!
    const hostId = `runtime:${input.environmentId}` as const
    const runtimeStatusByEnvironmentId = new Map(state.runtimeStatusByEnvironmentId ?? [])
    runtimeStatusByEnvironmentId.set(input.environmentId, {
      status: { runtimeId: input.environmentId }
    } as never)
    store.setState({
      runtimeEnvironments: [
        ...(state.runtimeEnvironments ?? []).filter((one) => one.id !== input.environmentId),
        { ...state.runtimeEnvironments?.[0], id: input.environmentId, name: input.name }
      ] as never,
      runtimeStatusByEnvironmentId,
      repos: [
        ...state.repos,
        {
          ...sourceRepo,
          id: input.repoId,
          displayName: input.repoName,
          path: `/srv/${input.repoName}`,
          upstream: undefined,
          gitRemoteIdentity: null,
          executionHostId: hostId
        }
      ],
      worktreesByRepo: {
        ...state.worktreesByRepo,
        [input.repoId]: [
          {
            ...sourceWorktree,
            id: input.worktreeId,
            repoId: input.repoId,
            path: `/srv/${input.repoName}`,
            displayName: 'main',
            branch: 'refs/heads/main',
            isMainWorktree: true,
            isArchived: false,
            isPinned: false,
            hostId,
            lastActivityAt: Date.now() - 120_000
          }
        ]
      }
    })
  }, host)
}

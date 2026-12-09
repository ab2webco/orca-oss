import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Why one mock keyed by host: a --environment command reads the caller here and the worktrees there.
const callMock = vi.fn()

vi.mock('../runtime-client', () => {
  class RuntimeClient {
    readonly isRemote: boolean

    constructor(
      _userDataPath?: string,
      _requestTimeoutMs?: number,
      remotePairingCode?: string | null,
      environmentSelector?: string | null
    ) {
      this.isRemote = Boolean(remotePairingCode || environmentSelector)
    }

    call = (method: string, params?: unknown) =>
      callMock(this.isRemote ? 'imac' : 'here', method, params)
  }

  class RuntimeClientError extends Error {
    readonly code: string

    constructor(code: string, message: string) {
      super(message)
      this.code = code
    }
  }

  return { RuntimeClient, RuntimeClientError, RuntimeRpcFailureError: RuntimeClientError }
})

import { main } from '../index'

type Repo = { id: string; displayName: string; path: string; key: string }
type Tree = { id: string; repoId: string; path: string; branch: string }

const ORCA = { id: 'r-orca', displayName: 'orca', path: '/p/orca', key: 'github.com/o/orca' }
const INBOX = { id: 'r-inbox', displayName: 'inbox', path: '/p/inbox', key: 'github.com/o/inbox' }
const FRONT = { id: 'r-front', displayName: 'front', path: '/p/front', key: 'github.com/o/front' }
const ORCA_ON_IMAC = { ...ORCA, id: 'r-imac-orca', path: '/i/orca' }
const BLUE_ON_IMAC = {
  id: 'r-imac-blue',
  displayName: 'blue',
  path: '/i/blue',
  key: 'github.com/o/blue'
}

const tree = (repo: Repo, name: string): Tree => ({
  id: `${repo.id}::${repo.path}-${name}`,
  repoId: repo.id,
  path: `${repo.path}-${name}`,
  branch: `refs/heads/${name}`
})
const SELF = tree(ORCA, 'self')
const MEMBER = tree(ORCA, 'member')
const INBOX_77 = tree(INBOX, 'pr-77')
const FRONT_1135 = tree(FRONT, 'cin-1135')
const IMAC_MEMBER = tree(ORCA_ON_IMAC, 'member')
const IMAC_BLUE = tree(BLUE_ON_IMAC, 'pr-20')

const HOSTS: Record<string, { repos: Repo[]; trees: Tree[] }> = {
  here: { repos: [ORCA, INBOX, FRONT], trees: [SELF, MEMBER, INBOX_77, FRONT_1135] },
  imac: { repos: [ORCA_ON_IMAC, BLUE_ON_IMAC], trees: [IMAC_MEMBER, IMAC_BLUE] }
}

const record = (repo: Repo) => ({
  id: repo.id,
  displayName: repo.displayName,
  path: repo.path,
  kind: 'git',
  projectGroupId: repo === FRONT ? 'group-cineco' : null,
  gitRemoteIdentity: { canonicalKey: repo.key, remoteName: 'origin', remoteUrl: '' }
})

function matches(one: Tree, selector: string): boolean {
  const [kind, value] = [
    selector.slice(0, selector.indexOf(':')),
    selector.slice(selector.indexOf(':') + 1)
  ]
  return kind === 'id'
    ? one.id === value
    : kind === 'path'
      ? one.path === value
      : kind === 'branch'
        ? one.branch === `refs/heads/${value}`
        : one.path.endsWith(`-${value}`)
}

let memberRepos: string[] | undefined

async function serve(host: string, method: string, params: Record<string, unknown> = {}) {
  const { repos, trees } = HOSTS[host]
  const ok = (result: unknown) => ({ id: 'req', ok: true, result, _meta: { runtimeId: host } })
  const selector = String(params.worktree ?? params.repo ?? '')
  switch (method) {
    case 'repo.list':
      return ok({ repos: repos.map(record) })
    case 'repo.show': {
      const repo = repos.find((one) => `id:${one.id}` === selector)
      if (!repo) {
        throw Object.assign(new Error('repo_not_found'), { code: 'repo_not_found' })
      }
      return ok({ repo: record(repo) })
    }
    case 'folderWorkspace.list':
      return ok({
        folderWorkspaces: [{ id: 'fw-1', projectGroupId: 'group-cineco', name: 'cineco' }]
      })
    case 'game.state':
      return ok({ lead: memberRepos ? { memberRepos } : undefined })
    case 'worktree.list':
    case 'worktree.ps': {
      const rows = trees.map((one) => ({ ...one, worktreeId: one.id }))
      const limit = typeof params.limit === 'number' ? params.limit : 200
      return ok({
        worktrees: rows.slice(0, limit),
        totalCount: rows.length,
        truncated: rows.length > limit
      })
    }
    case 'worktree.show': {
      const found = trees.find((one) => matches(one, selector))
      if (!found) {
        throw Object.assign(new Error('selector_not_found'), { code: 'selector_not_found' })
      }
      return ok({ worktree: found })
    }
    case 'worktree.rm':
      return ok({ removed: true })
    case 'worktree.processes':
      return ok({ supported: true, root: selector, processes: [], stopped: [], protected: [] })
    default:
      throw new Error(`unexpected ${method}`)
  }
}

const printed = (): string =>
  [...vi.mocked(console.log).mock.calls, ...vi.mocked(console.error).mock.calls]
    .map((call) => String(call[0]))
    .join('\n')
const removedOn = (host: string) =>
  callMock.mock.calls.filter((call) => call[0] === host && call[1] === 'worktree.rm')
const listedPaths = (): string[] =>
  JSON.parse(String(vi.mocked(console.log).mock.calls[0][0])).result.worktrees.map(
    (one: Tree) => one.path
  )

const SAVED = [
  'ORCA_WORKTREE_ID',
  'ORCA_WORKSPACE_ID',
  'ORCA_AGENT_LAUNCH_TOKEN',
  'ORCA_GAME_ROLE',
  'ORCA_ENVIRONMENT'
]
let saved: Record<string, string | undefined> = {}

beforeEach(() => {
  vi.restoreAllMocks()
  callMock.mockReset()
  callMock.mockImplementation(serve)
  memberRepos = undefined
  process.exitCode = undefined
  saved = Object.fromEntries(SAVED.map((key) => [key, process.env[key]]))
  for (const key of SAVED) {
    delete process.env[key]
  }
  process.env.ORCA_WORKTREE_ID = SELF.id
  process.env.ORCA_AGENT_LAUNCH_TOKEN = 'launch-secret'
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  for (const key of SAVED) {
    if (saved[key] === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = saved[key]
    }
  }
})

describe('orca worktree commands from an agent session (ORCA-970)', () => {
  it("lists only the session's project, re-counted", async () => {
    await main(['worktree', 'list', '--json'], '/tmp')

    expect(listedPaths()).toEqual([SELF.path, MEMBER.path])
    expect(JSON.parse(String(vi.mocked(console.log).mock.calls[0][0])).result.totalCount).toBe(2)
  })

  it("keeps the project's rows when another project's fill the host's --limit", async () => {
    HOSTS.here.trees.unshift(INBOX_77)
    try {
      await main(['worktree', 'list', '--limit', '1', '--json'], '/tmp')
    } finally {
      HOSTS.here.trees.shift()
    }

    expect(listedPaths()).toEqual([SELF.path])
  })

  it('scopes a game member by its role when Orca gave it no launch token', async () => {
    delete process.env.ORCA_AGENT_LAUNCH_TOKEN
    process.env.ORCA_GAME_ROLE = 'member'

    await main(['worktree', 'ps', '--json'], '/tmp')

    expect(listedPaths()).toEqual([SELF.path, MEMBER.path])
  })

  it.each([
    ['id', `id:${INBOX_77.id}`],
    ['path', `path:${INBOX_77.path}`],
    ['branch', 'branch:pr-77'],
    ['name', 'name:pr-77']
  ])("refuses to remove another project's worktree by its %s", async (_kind, selector) => {
    await main(['worktree', 'rm', '--worktree', selector, '--force'], '/tmp')

    expect(process.exitCode).toBe(1)
    expect(printed()).toContain("is outside this agent session's project (orca)")
    expect(removedOn('here')).toHaveLength(0)
  })

  it("refuses show and processes on another project's worktree", async () => {
    await main(['worktree', 'show', '--worktree', `id:${INBOX_77.id}`], '/tmp')
    await main(['worktree', 'processes', '--worktree', `id:${INBOX_77.id}`, '--stop'], '/tmp')

    const called = callMock.mock.calls.map((call) => call[1])
    expect(called).not.toContain('worktree.processes')
    expect(printed().match(/outside this agent session's project/g)).toHaveLength(2)
  })

  it("removes its own project's worktree", async () => {
    await main(['worktree', 'rm', '--worktree', `id:${MEMBER.id}`], '/tmp')

    expect(process.exitCode).toBeUndefined()
    expect(removedOn('here')).toHaveLength(1)
  })

  it('lets a lead remove a member worktree in a repo its orca.yaml lists in memberRepos', async () => {
    memberRepos = ['github.com/o/front']

    await main(['worktree', 'rm', '--worktree', `id:${FRONT_1135.id}`], '/tmp')

    expect(removedOn('here')).toHaveLength(1)
  })

  it("lets a lead remove its member's worktree on a paired host, and nothing else there", async () => {
    await main(['worktree', 'rm', '--environment', 'imac', '--worktree', 'name:member'], '/tmp')
    await main(['worktree', 'rm', '--environment', 'imac', '--worktree', 'name:pr-20'], '/tmp')

    expect(removedOn('imac').map((call) => call[2].worktree)).toEqual(['name:member'])
    expect(printed()).toContain(`${IMAC_BLUE.path} is outside this agent session's project`)
  })

  // Why: the renderer sets ORCA_WORKSPACE_ID to a repo worktree's own id on every pane (ORCA-1658).
  it("keeps a lead pane's repo project when its ORCA_WORKSPACE_ID is its worktree id", async () => {
    process.env.ORCA_WORKSPACE_ID = SELF.id

    await main(['worktree', 'list', '--json'], '/tmp')
    await main(['worktree', 'rm', '--worktree', `id:${MEMBER.id}`], '/tmp')
    await main(['worktree', 'rm', '--environment', 'imac', '--worktree', 'name:member'], '/tmp')
    await main(['worktree', 'rm', '--environment', 'imac', '--worktree', 'name:pr-20'], '/tmp')
    await main(['worktree', 'rm', '--worktree', `id:${INBOX_77.id}`], '/tmp')

    expect(listedPaths()).toEqual([SELF.path, MEMBER.path])
    expect(removedOn('here').map((call) => call[2].worktree)).toEqual([`id:${MEMBER.id}`])
    expect(removedOn('imac').map((call) => call[2].worktree)).toEqual(['name:member'])
    expect(printed()).toContain(`${IMAC_BLUE.path} is outside this agent session's project (orca)`)
    expect(printed()).toContain(`${INBOX_77.path} is outside this agent session's project (orca)`)
  })

  it("scopes a folder workspace to its project group's repos", async () => {
    process.env.ORCA_WORKTREE_ID = 'fw-1'
    process.env.ORCA_WORKSPACE_ID = 'folder:fw-1'

    await main(['worktree', 'list', '--json'], '/tmp')
    await main(['worktree', 'rm', '--worktree', `id:${INBOX_77.id}`], '/tmp')

    expect(listedPaths()).toEqual([FRONT_1135.path])
    expect(printed()).toContain("is outside this agent session's project (cineco)")
    expect(removedOn('here')).toHaveLength(0)
  })

  it("leaves a person's own shell unscoped", async () => {
    delete process.env.ORCA_AGENT_LAUNCH_TOKEN

    await main(['worktree', 'list', '--json'], '/tmp')
    await main(['worktree', 'rm', '--worktree', `id:${INBOX_77.id}`], '/tmp')

    expect(listedPaths()).toHaveLength(4)
    expect(removedOn('here')).toHaveLength(1)
  })
})

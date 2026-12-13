import { describe, expect, it } from 'vitest'
import type { ExecutionHostId } from '../../../shared/execution-host'
import type { Project, ProjectHostSetup } from '../../../shared/project-types'
import type { Repo } from '../../../shared/repo-types'
import {
  getDefaultWorkspaceHostId,
  getWorkspaceCreationHostPreference,
  initialTargetYieldsToDefaultHost,
  preferDefaultWorkspaceHost
} from './default-workspace-host'
import { resolveWorkspaceCreationTarget } from './project-host-workspace-target'

function makeRepo(id: string, overrides: Partial<Repo> = {}): Repo {
  return { id, path: `/repos/${id}`, displayName: id, badgeColor: '#000', addedAt: 1, ...overrides }
}

function makeSetup(
  projectId: string,
  hostId: ExecutionHostId,
  repoId: string,
  overrides: Partial<ProjectHostSetup> = {}
): ProjectHostSetup {
  return {
    id: repoId,
    projectId,
    hostId,
    repoId,
    path: `/repos/${repoId}`,
    displayName: repoId,
    setupState: 'ready',
    setupMethod: 'legacy-repo',
    createdAt: 1,
    updatedAt: 1,
    ...overrides
  }
}

function makeProject(id: string, sourceRepoIds: string[]): Project {
  return { id, displayName: id, badgeColor: '#000', sourceRepoIds, createdAt: 1, updatedAt: 1 }
}

// One project set up on this computer, an SSH host and a paired Orca server.
const repos = [
  makeRepo('orca-local'),
  makeRepo('orca-ssh', { connectionId: 'builder' }),
  makeRepo('orca-runtime', { executionHostId: 'runtime:studio' }),
  makeRepo('notes-local', { kind: 'folder' }),
  makeRepo('notes-runtime', { kind: 'folder', executionHostId: 'runtime:studio' })
]
const projects = [
  makeProject('orca', ['orca-local', 'orca-ssh', 'orca-runtime']),
  makeProject('notes', ['notes-local', 'notes-runtime'])
]
const projectHostSetups = [
  makeSetup('orca', 'local', 'orca-local'),
  makeSetup('orca', 'ssh:builder', 'orca-ssh'),
  makeSetup('orca', 'runtime:studio', 'orca-runtime'),
  makeSetup('notes', 'local', 'notes-local'),
  makeSetup('notes', 'runtime:studio', 'notes-runtime')
]
const model = { eligibleRepos: repos, projects, projectHostSetups }

function resolveFromActiveRepo(activeRepoId: string) {
  return resolveWorkspaceCreationTarget({ ...model, activeRepoId })
}

describe('getWorkspaceCreationHostPreference', () => {
  it('keeps a sidebar narrowed to one host over the Settings default', () => {
    expect(getWorkspaceCreationHostPreference('ssh:builder', 'runtime:studio')).toBe('ssh:builder')
  })

  it('uses the Settings default while the sidebar shows every host', () => {
    expect(getWorkspaceCreationHostPreference('all', 'ssh:builder')).toBe('ssh:builder')
  })

  it('has no preference with no default and every host shown', () => {
    expect(getWorkspaceCreationHostPreference('all', null)).toBe('all')
  })
})

describe('initialTargetYieldsToDefaultHost', () => {
  const fallback = {
    draftRepoId: null,
    prefersInitialRepo: false,
    runSeed: {},
    sidebarScope: 'all' as const
  }

  it('yields when the composer only fell back to the active or first repo', () => {
    expect(initialTargetYieldsToDefaultHost(fallback)).toBe(true)
  })

  it.each([
    ['a draft in progress', { draftRepoId: 'orca-local' }],
    ['an explicit repo', { prefersInitialRepo: true }],
    ['a task source project', { runSeed: { projectId: 'orca' } }],
    ['a task source host', { runSeed: { hostId: 'ssh:builder' } }],
    ['a one-host sidebar', { sidebarScope: 'ssh:builder' as const }]
  ])('keeps %s', (_name, override) => {
    expect(initialTargetYieldsToDefaultHost({ ...fallback, ...override })).toBe(false)
  })
})

describe('getDefaultWorkspaceHostId', () => {
  it('reads a stored SSH host and drops a malformed value', () => {
    expect(getDefaultWorkspaceHostId({ defaultWorkspaceHostId: 'ssh:builder' })).toBe('ssh:builder')
    expect(getDefaultWorkspaceHostId({ defaultWorkspaceHostId: 'nonsense' })).toBeNull()
    expect(getDefaultWorkspaceHostId(undefined)).toBeNull()
  })
})

describe('preferDefaultWorkspaceHost', () => {
  it('opens the active project on the SSH default host instead of this computer', () => {
    const resolution = preferDefaultWorkspaceHost(
      resolveFromActiveRepo('orca-local'),
      model,
      'ssh:builder'
    )

    expect(resolution).toMatchObject({
      status: 'ready',
      target: { hostId: 'ssh:builder', repoId: 'orca-ssh' }
    })
  })

  it('opens a folder workspace project on the paired Orca server default', () => {
    const resolution = preferDefaultWorkspaceHost(
      resolveFromActiveRepo('notes-local'),
      model,
      'runtime:studio'
    )

    expect(resolution).toMatchObject({
      status: 'ready',
      target: { hostId: 'runtime:studio', repoId: 'notes-runtime' }
    })
  })

  it('keeps the original host when the project is not set up on the default host', () => {
    const resolution = preferDefaultWorkspaceHost(
      resolveFromActiveRepo('notes-local'),
      model,
      'ssh:builder'
    )

    expect(resolution).toMatchObject({ status: 'ready', target: { repoId: 'notes-local' } })
  })

  it('keeps the original host when the default host was removed from Orca', () => {
    const actionableHostIds = new Set<ExecutionHostId>(['local', 'runtime:studio'])
    const resolution = preferDefaultWorkspaceHost(
      resolveWorkspaceCreationTarget({ ...model, actionableHostIds, activeRepoId: 'orca-local' }),
      { ...model, actionableHostIds },
      'ssh:builder'
    )

    expect(resolution).toMatchObject({ status: 'ready', target: { repoId: 'orca-local' } })
  })

  it('keeps the original host when the setup there is not ready', () => {
    const setups = projectHostSetups.map((setup) =>
      setup.repoId === 'orca-ssh' ? { ...setup, setupState: 'not-set-up' as const } : setup
    )
    const input = { ...model, projectHostSetups: setups }
    const resolution = preferDefaultWorkspaceHost(
      resolveWorkspaceCreationTarget({ ...input, activeRepoId: 'orca-local' }),
      input,
      'ssh:builder'
    )

    expect(resolution).toMatchObject({ status: 'ready', target: { repoId: 'orca-local' } })
  })

  it('changes nothing without a default host', () => {
    const original = resolveFromActiveRepo('orca-local')

    expect(preferDefaultWorkspaceHost(original, model, null)).toBe(original)
  })
})

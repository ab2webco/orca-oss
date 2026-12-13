import { rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type {
  PlaneConnectionStatus,
  PlaneProject,
  PlaneWorkItem
} from '../../src/shared/plane-types'
import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'

// ORCA-1688: Tasks opened from a project starts on the tracker project its orca.yaml sets up,
// not on every project, and never asks Plane for every project on the way there.
const WORKSPACE = {
  id: 'e2e-ws',
  baseUrl: 'https://plane.example.com',
  workspaceSlug: 'acme',
  displayName: 'Acme'
}
const STATUS: PlaneConnectionStatus = {
  connected: true,
  viewer: { id: 'e2e-viewer', displayName: 'Viewer', email: 'viewer@example.com' },
  workspaces: [WORKSPACE],
  activeWorkspaceId: WORKSPACE.id,
  selectedWorkspaceId: WORKSPACE.id
}
const OTHER: PlaneProject = { id: 'proj-other', identifier: 'OTH', name: 'Other project' }
const OWN: PlaneProject = { id: 'proj-inbox', identifier: 'INB', name: 'Inbox project' }

const itemOf = (project: PlaneProject, title: string): PlaneWorkItem => ({
  id: `${project.id}-1`,
  sequenceId: 1,
  identifier: `${project.identifier}-1`,
  title,
  url: `https://plane.example.com/acme/browse/${project.identifier}-1/`,
  workspaceId: WORKSPACE.id,
  project: { id: project.id, identifier: project.identifier, name: project.name },
  state: { id: `${project.id}-todo`, name: 'Todo', group: 'unstarted', color: '#3f76ff' },
  priority: 'none',
  assignees: [],
  labels: [],
  createdAt: '2026-12-10T09:00:00.000Z',
  updatedAt: '2026-12-10T10:00:00.000Z'
})

const ORCA_YAML = [
  'orchestratorGame:',
  '  todo:',
  '    provider: plane',
  `    project: ${OWN.id}`,
  `    workspace: ${WORKSPACE.workspaceSlug}`,
  ''
].join('\n')

test('Tasks opened from a project starts on the Plane project its orca.yaml names', async ({
  electronApp,
  orcaPage
}) => {
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  const worktreePath = await orcaPage.evaluate(
    (id) => window.__store!.getState().getKnownWorktreeById(id)!.path,
    worktreeId
  )
  const projectYaml = path.join(worktreePath, 'orca.yaml')
  writeFileSync(projectYaml, ORCA_YAML)
  try {
    await electronApp.evaluate(
      ({ ipcMain }, fixture) => {
        const calls: (string | null)[] = []
        ;(globalThis as { __planeListCalls?: (string | null)[] }).__planeListCalls = calls
        const serve = (channel: string, value: (args: unknown) => unknown): void => {
          ipcMain.removeHandler(channel)
          ipcMain.handle(channel, async (_event, args) => value(args))
        }
        serve('plane:status', () => fixture.status)
        serve('plane:selectWorkspace', () => fixture.status)
        serve('plane:listProjects', () => fixture.projects)
        serve('plane:listStates', () => [])
        serve('plane:listMembers', () => [])
        serve('plane:listLabels', () => [])
        serve('plane:listWorkItems', (args) => {
          const projectId = (args as { projectId?: string } | undefined)?.projectId ?? null
          calls.push(projectId)
          return fixture.items.filter((one) => projectId === null || one.project.id === projectId)
        })
      },
      {
        status: STATUS,
        projects: [OTHER, OWN],
        items: [itemOf(OTHER, 'Ticket of another project'), itemOf(OWN, 'Ticket of this project')]
      }
    )
    await writeSettings(orcaPage, {
      defaultTaskSource: 'github',
      defaultPlaneSelection: null,
      planeViewMode: 'list'
    })
    await orcaPage.evaluate(async () => {
      const store = window.__store!
      store.getState().setTaskResumeState({ planeProjectId: undefined })
      await store.getState().checkPlaneConnection(true)
      // As the Team panel's View tasks and the sidebar's Tasks open it: no source, no project.
      store.getState().openTaskPage()
    })

    await expect(orcaPage.locator('[data-task-source="plane"]')).toHaveAttribute(
      'aria-pressed',
      'true',
      { timeout: 15_000 }
    )
    await expect(orcaPage.getByRole('combobox', { name: 'Plane project' })).toHaveText(OWN.name)
    await expect(orcaPage.getByText('Ticket of this project')).toBeVisible()
    await expect(orcaPage.getByText('Ticket of another project')).toHaveCount(0)
    const calls = await electronApp.evaluate(
      () => (globalThis as { __planeListCalls?: (string | null)[] }).__planeListCalls ?? []
    )
    expect(calls.length).toBeGreaterThan(0)
    expect(calls.filter((projectId) => projectId !== OWN.id)).toEqual([])
  } finally {
    rmSync(projectYaml, { force: true })
  }
})

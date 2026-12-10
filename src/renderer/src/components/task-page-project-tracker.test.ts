import { describe, expect, it } from 'vitest'
import {
  launchRepoIdForPlaneProject,
  projectTrackerOf,
  resolveTaskPagePlaneSeed,
  type ProjectTracker
} from './task-page-project-tracker'

const workspaces = [
  { id: 'ws-1', workspaceSlug: 'acme' },
  { id: 'ws-2', workspaceSlug: 'beta' }
]
const planeTracker: ProjectTracker = { provider: 'plane', project: 'proj-inbox', workspace: 'beta' }

describe('projectTrackerOf', () => {
  it("reads the Plane project and workspace from the project's orca.yaml", () => {
    expect(
      projectTrackerOf({
        repoId: 'repo-inbox',
        layers: {
          project: { todo: { provider: 'plane', project: 'proj-inbox', workspace: 'beta' } }
        },
        planeProjectRepoLinks: null
      })
    ).toEqual(planeTracker)
  })

  it("lets this machine's layer override orca.yaml", () => {
    expect(
      projectTrackerOf({
        repoId: 'repo-inbox',
        layers: {
          project: { todo: { provider: 'plane', project: 'proj-inbox' } },
          local: { todo: { provider: 'jira', project: 'CIN' } }
        },
        planeProjectRepoLinks: null
      })
    ).toEqual({ provider: 'jira', project: 'CIN', workspace: null })
  })

  it('names no single project when the source lists several', () => {
    expect(
      projectTrackerOf({
        repoId: 'repo-inbox',
        layers: { project: { todo: { provider: 'linear', project: ['ENG', 'OPS'] } } },
        planeProjectRepoLinks: null
      })
    ).toEqual({ provider: 'linear', project: null, workspace: null })
  })

  it('falls back to the Plane project linked to the repo', () => {
    expect(
      projectTrackerOf({
        repoId: 'repo-inbox',
        layers: {},
        planeProjectRepoLinks: { 'proj-other': 'repo-other', 'proj-inbox': 'repo-inbox' }
      })
    ).toEqual({ provider: 'plane', project: 'proj-inbox', workspace: null })
  })

  it('has no tracker without a project, with none set up, or with the To Do off', () => {
    const links = { 'proj-inbox': 'repo-inbox' }
    expect(projectTrackerOf({ repoId: null, layers: {}, planeProjectRepoLinks: links })).toBeNull()
    expect(
      projectTrackerOf({ repoId: 'repo-x', layers: {}, planeProjectRepoLinks: links })
    ).toBeNull()
    expect(
      projectTrackerOf({
        repoId: 'repo-inbox',
        layers: { project: { todo: 'off' } },
        planeProjectRepoLinks: links
      })
    ).toBeNull()
  })

  it('ignores an invalid todo layer instead of trusting it', () => {
    expect(
      projectTrackerOf({
        repoId: 'repo-inbox',
        layers: { project: { todo: { provider: 'trello' } as never } },
        planeProjectRepoLinks: null
      })
    ).toBeNull()
  })
})

describe('resolveTaskPagePlaneSeed', () => {
  const base = {
    tracker: null,
    resumeProjectId: null,
    defaultSelection: null,
    workspaces,
    selectedWorkspaceId: 'ws-1'
  }

  it("opens on the project's own Plane project and workspace, not all projects", () => {
    expect(resolveTaskPagePlaneSeed({ ...base, tracker: planeTracker })).toEqual({
      workspaceId: 'ws-2',
      projectId: 'proj-inbox'
    })
  })

  it("puts the project's tracker before an earlier session's project and Settings' default", () => {
    expect(
      resolveTaskPagePlaneSeed({
        ...base,
        tracker: planeTracker,
        resumeProjectId: 'proj-earlier',
        defaultSelection: { workspaceSlug: 'acme', projectId: 'proj-default' }
      })
    ).toEqual({ workspaceId: 'ws-2', projectId: 'proj-inbox' })
  })

  it('keeps the selected workspace when the tracker names none', () => {
    expect(
      resolveTaskPagePlaneSeed({ ...base, tracker: { ...planeTracker, workspace: null } })
    ).toEqual({ workspaceId: 'ws-1', projectId: 'proj-inbox' })
  })

  it('uses the only workspace when all workspaces are selected and the tracker names none', () => {
    expect(
      resolveTaskPagePlaneSeed({
        ...base,
        workspaces: [workspaces[1]],
        selectedWorkspaceId: 'all',
        tracker: { ...planeTracker, workspace: null }
      })
    ).toEqual({ workspaceId: 'ws-2', projectId: 'proj-inbox' })
  })

  it("falls back to the earlier behavior when the tracker's workspace is not connected", () => {
    expect(
      resolveTaskPagePlaneSeed({
        ...base,
        tracker: { ...planeTracker, workspace: 'gone' },
        resumeProjectId: 'proj-earlier'
      })
    ).toEqual({ workspaceId: null, projectId: 'proj-earlier' })
  })

  it('ignores a tracker of another provider', () => {
    expect(
      resolveTaskPagePlaneSeed({
        ...base,
        tracker: { provider: 'jira', project: 'CIN', workspace: null },
        defaultSelection: { workspaceSlug: 'beta', projectId: 'proj-default' }
      })
    ).toEqual({ workspaceId: 'ws-2', projectId: 'proj-default' })
  })

  it('starts on all projects only when nothing names a project', () => {
    expect(resolveTaskPagePlaneSeed(base)).toEqual({ workspaceId: null, projectId: 'all' })
  })
})

describe('launchRepoIdForPlaneProject', () => {
  it('prefers the repo the Plane project last launched into', () => {
    expect(
      launchRepoIdForPlaneProject({
        planeProjectId: 'proj-inbox',
        planeProjectRepoLinks: { 'proj-inbox': 'repo-last' },
        tracker: planeTracker,
        trackerRepoId: 'repo-inbox'
      })
    ).toBe('repo-last')
  })

  it("launches a ticket of the project's own tracker into that project", () => {
    expect(
      launchRepoIdForPlaneProject({
        planeProjectId: 'proj-inbox',
        planeProjectRepoLinks: null,
        tracker: planeTracker,
        trackerRepoId: 'repo-inbox'
      })
    ).toBe('repo-inbox')
  })

  it('preselects nothing for a ticket from another Plane project', () => {
    expect(
      launchRepoIdForPlaneProject({
        planeProjectId: 'proj-other',
        planeProjectRepoLinks: null,
        tracker: planeTracker,
        trackerRepoId: 'repo-inbox'
      })
    ).toBeNull()
  })
})

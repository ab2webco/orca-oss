import { describe, expect, it } from 'vitest'
import type { FolderWorkspace } from './folder-workspace-types'
import {
  toUpstreamFolderWorkspace,
  toUpstreamFolderWorkspaces,
  toUpstreamTaskSourceContext
} from './folder-workspace-upstream-boundary'
import type { TaskSourceContext } from './task-source-context'

const github: TaskSourceContext = {
  kind: 'task-source',
  provider: 'github',
  projectId: 'p1',
  hostId: 'local',
  providerIdentity: { provider: 'github', owner: 'o', repo: 'r' }
}
const plane: TaskSourceContext = {
  kind: 'task-source',
  provider: 'plane',
  projectId: 'p2',
  hostId: 'local',
  providerIdentity: { provider: 'plane', workspaceSlug: 'w', projectId: 'p2' }
}

function workspace(extra: Partial<FolderWorkspace> = {}): FolderWorkspace {
  return {
    id: 'f1',
    projectGroupId: 'g1',
    name: 'notes',
    folderPath: '/notes',
    linkedTask: null,
    comment: '',
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 1,
    createdAt: 1,
    updatedAt: 1,
    ...extra
  }
}

describe('folder workspaces for upstream code', () => {
  it('keeps a task link upstream knows, and reads a Plane link as unlinked', () => {
    expect(toUpstreamTaskSourceContext(github)).toEqual(github)
    expect(toUpstreamTaskSourceContext(plane)).toBeNull()
    expect(toUpstreamTaskSourceContext(undefined)).toBeUndefined()
  })

  it('hands over the same object and array when nothing needs mapping', () => {
    const plain = workspace({ linkedTaskSourceContext: github, createdWithAgent: 'claude' })
    const list = [plain, workspace({ id: 'f2' })]
    expect(toUpstreamFolderWorkspace(plain)).toBe(plain)
    expect(toUpstreamFolderWorkspaces(list)).toBe(list)
  })

  it('copies only a workspace with a Plane link or claude-zai, leaving ours untouched', () => {
    const linked = workspace({ linkedTaskSourceContext: plane })
    const zai = workspace({ id: 'f3', createdWithAgent: 'claude-zai' })
    const mapped = toUpstreamFolderWorkspaces([linked, zai])

    expect(mapped[0]).not.toBe(linked)
    expect(mapped[0].linkedTaskSourceContext).toBeNull()
    expect(mapped[1].createdWithAgent).toBe('claude')
    expect(linked.linkedTaskSourceContext).toBe(plane)
    expect(zai.createdWithAgent).toBe('claude-zai')
  })
})

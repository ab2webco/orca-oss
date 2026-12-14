import { describe, expect, it } from 'vitest'
import type { FolderWorkspace } from '../../shared/types'
import { folderWorkspaceById } from './folder-workspace-lookup'

const store = {
  getFolderWorkspaces: () => [{ id: 'fw-1' }, { id: 'fw-2' }] as unknown as FolderWorkspace[]
}

describe('folderWorkspaceById', () => {
  it('returns the named folder workspace, and null once it is gone', () => {
    expect(folderWorkspaceById(store, { folderWorkspaceId: 'fw-2' })).toEqual({ id: 'fw-2' })
    expect(folderWorkspaceById(store, { folderWorkspaceId: 'fw-9' })).toBeNull()
  })

  it('refuses a request that names no folder workspace', () => {
    expect(() => folderWorkspaceById(store, {})).toThrow('invalid_folder_workspace_get_args')
    expect(() => folderWorkspaceById(store, null)).toThrow('invalid_folder_workspace_get_args')
  })
})

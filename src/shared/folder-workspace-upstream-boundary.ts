import type { FolderWorkspace as UpstreamFolderWorkspace } from './folder-workspaces/folder-workspace-types'
import type { FolderWorkspace } from './folder-workspace-types'
import type { TaskSourceContext } from './task-source-context'
import type { TaskSourceContext as UpstreamTaskSourceContext } from './work-items/task-source-context'
import { isTaskProvider } from './work-items/task-providers'

/** Our task link as upstream's copied views read it. Upstream knows no Plane task, so a Plane link
 *  reads there as unlinked; our store keeps it. For display and identity only. */
export function toUpstreamTaskSourceContext(
  context: TaskSourceContext | null | undefined
): UpstreamTaskSourceContext | null | undefined {
  if (!context) {
    return context
  }
  if (!isTaskProvider(context.provider)) {
    return null
  }
  const identity = context.providerIdentity
  return {
    ...context,
    provider: context.provider,
    providerIdentity: identity?.provider === 'plane' ? null : identity
  }
}

function needsUpstreamCopy(workspace: FolderWorkspace): boolean {
  const context = workspace.linkedTaskSourceContext
  return (
    !!context &&
    (!isTaskProvider(context.provider) || context.providerIdentity?.provider === 'plane')
  )
}

/** Our folder workspace for upstream's copied code. The same object unless it carries a Plane link, so memoized selectors downstream keep their identity. */
export function toUpstreamFolderWorkspace(workspace: FolderWorkspace): UpstreamFolderWorkspace {
  if (!needsUpstreamCopy(workspace)) {
    return workspace as UpstreamFolderWorkspace
  }
  return {
    ...workspace,
    linkedTaskSourceContext: toUpstreamTaskSourceContext(workspace.linkedTaskSourceContext)
  }
}

/** A list of our folder workspaces for upstream's copied code; the same array when none needs a copy. */
export function toUpstreamFolderWorkspaces(
  workspaces: readonly FolderWorkspace[]
): readonly UpstreamFolderWorkspace[] {
  return workspaces.some(needsUpstreamCopy)
    ? workspaces.map(toUpstreamFolderWorkspace)
    : (workspaces as readonly UpstreamFolderWorkspace[])
}

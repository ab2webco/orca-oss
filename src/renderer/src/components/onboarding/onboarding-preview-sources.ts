import { useEffect, useState } from 'react'
import { useAppStore } from '@/store'
import { readFileExplorerDirectory } from '@/components/right-sidebar/file-explorer-directory-listing'
import { planeListProjects, planeListStates } from '@/runtime/runtime-plane-client'
import type { PlaneState } from '../../../../shared/plane-types'
import type { RateLimitWindow } from '../../../../shared/rate-limit-types'

export type ProjectTreeEntry = { name: string; isDirectory: boolean }

export type ProjectTree = {
  name: string | null
  /** The open workspace's top level; null while it reads or when it cannot be read. */
  entries: readonly ProjectTreeEntry[] | null
}

const TREE_LIMIT = 12

/** The open workspace's top-level files, read the way the file explorer reads them (SSH too). */
export function useProjectTree(): ProjectTree {
  const worktreeId = useAppStore((s) => s.activeWorktreeId)
  const worktree = useAppStore((s) =>
    s.activeWorktreeId ? (s.getKnownWorktreeById(s.activeWorktreeId) ?? null) : null
  )
  const name = useAppStore((s) =>
    worktree ? (s.repos.find((repo) => repo.id === worktree.repoId)?.displayName ?? null) : null
  )
  const path = worktree?.path ?? null
  const [entries, setEntries] = useState<readonly ProjectTreeEntry[] | null>(null)
  useEffect(() => {
    setEntries(null)
    if (!worktreeId || !path) {
      return
    }
    let live = true
    readFileExplorerDirectory(worktreeId, path, path)
      .then((listing) => {
        if (live) {
          setEntries(
            listing.entries
              .filter((entry) => !entry.name.startsWith('.git'))
              .slice(0, TREE_LIMIT)
              .map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory }))
          )
        }
      })
      .catch(() => {
        if (live) {
          setEntries([])
        }
      })
    return () => {
      live = false
    }
  }, [worktreeId, path])
  return { name, entries }
}

export type AccountQuota = { session: number | null; weekly: number | null }

const percentOf = (window: RateLimitWindow | null | undefined): number | null =>
  window ? window.usedPercent : null

/** The system Claude login's own 5h and 7d use, which the status bar reads too. */
export function useSystemLoginQuota(): AccountQuota | null {
  const claude = useAppStore((s) => s.rateLimits?.claude ?? null)
  if (!claude || (claude.session === null && claude.weekly === null)) {
    return null
  }
  return { session: percentOf(claude.session), weekly: percentOf(claude.weekly) }
}

export type TrackerColumns =
  | { kind: 'none' }
  | { kind: 'reading' }
  | { kind: 'read'; columns: readonly PlaneState[] }

/** The tracker's board columns; only Plane exposes them here, from the project orca.yaml names. */
export function useTrackerColumns(provider: string | null, project: string | null): TrackerColumns {
  const settings = useAppStore((s) => s.settings)
  const connected = useAppStore((s) => s.planeStatus.connected)
  const [columns, setColumns] = useState<TrackerColumns>({ kind: 'none' })
  const runtimeId = settings?.activeRuntimeEnvironmentId ?? null
  useEffect(() => {
    if (provider !== 'plane' || !project || !connected) {
      setColumns({ kind: 'none' })
      return
    }
    let live = true
    setColumns({ kind: 'reading' })
    const runtime = { activeRuntimeEnvironmentId: runtimeId ?? undefined }
    void (async () => {
      try {
        const projects = await planeListProjects(runtime)
        const match = projects.find((one) => one.id === project || one.identifier === project)
        const states = match ? await planeListStates(runtime, match.id, match.workspaceId) : []
        if (live) {
          setColumns(
            states.length > 0
              ? {
                  kind: 'read',
                  columns: [...states].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0))
                }
              : { kind: 'none' }
          )
        }
      } catch {
        if (live) {
          setColumns({ kind: 'none' })
        }
      }
    })()
    return () => {
      live = false
    }
  }, [provider, project, connected, runtimeId])
  return columns
}

import { create } from 'zustand'

// Why a repo id no repo has: an empty repo filter means every repo, and a scope can keep none.
const NO_REPO: readonly string[] = ['\u0000no-repo']

/** The person's own project filter narrowed by the list's scope; theirs alone with no scope. */
export function scopedFilterRepoIds(
  chosen: readonly string[],
  scope: readonly string[] | null
): readonly string[] {
  if (scope === null) {
    return chosen
  }
  const kept = chosen.length === 0 ? scope : scope.filter((id) => chosen.includes(id))
  return kept.length > 0 ? kept : NO_REPO
}

type SidebarListScopeState = {
  repoIds: readonly string[] | null
  /** The search text; kept outside the field so a collapsed search still filters until cleared. */
  query: string
}

// Why a module store: the list, its filter row and the Cmd+1-9 numbering read one scope.
export const useSidebarListScopeStore = create<SidebarListScopeState>(() => ({
  repoIds: null,
  query: ''
}))

export const TEAM_SIDEBAR_PROJECT_CHIPS = ['all', 'active', 'lead', 'recent'] as const
export type TeamSidebarProjectChip = (typeof TEAM_SIDEBAR_PROJECT_CHIPS)[number]

/** The Team sidebar's Projects choices, kept across restarts (ORCA-1757). */
export type TeamSidebarProjectPrefs = {
  /** No chip filters now (ORCA-1783); kept because an older host's ui.set refuses prefs without it. */
  chip: TeamSidebarProjectChip
  /** An execution host id; null shows every host. */
  hostId: string | null
  /** Project names (a project folds the same repo on every host), pinned on top. */
  pinned: string[]
  othersOpen: boolean
  /** Teams the person opened in the Team list, by project name; absent when none (ORCA-1783). */
  teamsOpen?: string[]
  /** Teams the person closed, by project name, so the open project's team stays closed too. */
  teamsClosed?: string[]
}

export const DEFAULT_TEAM_SIDEBAR_PROJECT_PREFS: TeamSidebarProjectPrefs = {
  chip: 'all',
  hostId: null,
  pinned: [],
  othersOpen: false
}

// Why caps: the file is hand-editable and synced; a bad value must not grow the UI state unbounded.
const MAX_PINNED = 200
const MAX_TEXT = 500

const textOf = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_TEXT ? value : null

const namesOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.flatMap((one) => textOf(one) ?? []))].slice(0, MAX_PINNED)
    : []

/** Absent stays absent; anything else reads as valid prefs, each bad field at its default. */
export function normalizeTeamSidebarProjectPrefs(
  value: unknown
): TeamSidebarProjectPrefs | undefined {
  if (value === undefined || value === null || typeof value !== 'object') {
    return undefined
  }
  const raw = value as Record<string, unknown>
  const chip = TEAM_SIDEBAR_PROJECT_CHIPS.find((one) => one === raw.chip) ?? 'all'
  const teamsOpen = namesOf(raw.teamsOpen)
  const teamsClosed = namesOf(raw.teamsClosed)
  return {
    chip,
    hostId: textOf(raw.hostId),
    pinned: namesOf(raw.pinned),
    othersOpen: raw.othersOpen === true,
    ...(teamsOpen.length > 0 ? { teamsOpen } : {}),
    ...(teamsClosed.length > 0 ? { teamsClosed } : {})
  }
}

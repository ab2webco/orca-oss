import { create } from 'zustand'

/** Teams the person opened or closed in the Team list, by lead key or project name (ORCA-1783). */
export type TeamSidebarTeamChoices = { open: string[]; closed: string[] }

// Why this device only: it is view state, and a released host's strict prefs schema drops the
// whole synced Projects value (pins included) for a field it does not know.
export const TEAM_SIDEBAR_TEAM_CHOICES_KEY = 'orca.teamSidebar.teamChoices.v1'
// Why a cap: the names are kept in storage, which must not grow without bound.
const MAX_TEAMS = 200
const MAX_TEXT = 500

const namesOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? [
        ...new Set(
          value.filter(
            (one): one is string =>
              typeof one === 'string' && one.length > 0 && one.length <= MAX_TEXT
          )
        )
      ].slice(0, MAX_TEAMS)
    : []

// Why try/catch: storage may be blocked or absent, and every team still opens at its default.
export function readTeamSidebarTeamChoices(): TeamSidebarTeamChoices {
  try {
    const raw: unknown = JSON.parse(
      window.localStorage.getItem(TEAM_SIDEBAR_TEAM_CHOICES_KEY) ?? '{}'
    )
    const record = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
    return { open: namesOf(record.open), closed: namesOf(record.closed) }
  } catch {
    return { open: [], closed: [] }
  }
}

function writeTeamSidebarTeamChoices(choices: TeamSidebarTeamChoices): void {
  try {
    window.localStorage.setItem(TEAM_SIDEBAR_TEAM_CHOICES_KEY, JSON.stringify(choices))
  } catch {
    // Kept for this session only.
  }
}

export const useTeamSidebarTeamChoicesStore = create<TeamSidebarTeamChoices>(() =>
  readTeamSidebarTeamChoices()
)

/** Changes the team choices and keeps them on this device, so a reload keeps them. */
export function updateTeamSidebarTeamChoices(
  change: (choices: TeamSidebarTeamChoices) => TeamSidebarTeamChoices
): void {
  const next = change(useTeamSidebarTeamChoicesStore.getState())
  const capped = { open: next.open.slice(0, MAX_TEAMS), closed: next.closed.slice(0, MAX_TEAMS) }
  useTeamSidebarTeamChoicesStore.setState(capped, true)
  writeTeamSidebarTeamChoices(capped)
}

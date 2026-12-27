import { z } from 'zod'
import { TEAM_SIDEBAR_PROJECT_CHIPS } from '../../../../shared/team-sidebar-project-prefs'

/** The Team sidebar's Projects choices (ORCA-1757); the store normalizes them again on write. */
export const TeamSidebarProjectPrefsUpdate = z
  .object({
    chip: z.enum(TEAM_SIDEBAR_PROJECT_CHIPS),
    hostId: z.string().max(500).nullable(),
    pinned: z.array(z.string().max(500)).max(200),
    othersOpen: z.boolean(),
    teamsOpen: z.array(z.string().max(500)).max(200).optional(),
    teamsClosed: z.array(z.string().max(500)).max(200).optional()
  })
  .strict()

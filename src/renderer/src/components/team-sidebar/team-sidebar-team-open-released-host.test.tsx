// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { TEAM_SIDEBAR_PROJECT_CHIPS } from '../../../../shared/team-sidebar-project-prefs'

// Why a copy: the Projects prefs schema a released host already runs, which cannot change, and its
// ui.set tolerance (ui-update-value-tolerance.ts), which drops a value it cannot parse.
const ReleasedUiUpdate = z
  .object({
    teamSidebarProjects: z
      .object({
        chip: z.enum(TEAM_SIDEBAR_PROJECT_CHIPS),
        hostId: z.string().max(500).nullable(),
        pinned: z.array(z.string().max(500)).max(200),
        othersOpen: z.boolean()
      })
      .strict()
      .optional()
      .catch(() => undefined)
  })
  .strict()

const set = vi.fn(async (_update: unknown) => {})
const roots: ReturnType<typeof createRoot>[] = []

async function teamOpenAfterLoad(): Promise<{ open: boolean; toggle: () => void }> {
  const { useTeamSidebarTeamOpen } = await import('./use-team-sidebar-team-open')
  const seen: { open: boolean; toggle: () => void }[] = []
  function Probe(): null {
    seen.push(useTeamSidebarTeamOpen('lead-cineco', 'cineco', false))
    return null
  }
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  roots.push(root)
  await act(async () => root.render(<Probe />))
  return seen.at(-1)!
}

beforeEach(() => {
  window.localStorage.clear()
  set.mockClear()
  ;(window as unknown as { api: unknown }).api = { ui: { get: async () => ({}), set } }
  vi.resetModules()
})
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  document.body.innerHTML = ''
})

// ORCA-1783, fourth review A1: a team's open state is this device's view state, never synced prefs.
describe('a team toggle next to a released host', () => {
  it('keeps the pin a released host parses, and the toggle survives a reload', async () => {
    const before = await teamOpenAfterLoad()
    expect(before.open).toBe(false)
    await act(async () => before.toggle())

    const { updateTeamSidebarProjectPrefs } = await import('./team-sidebar-project-prefs-store')
    updateTeamSidebarProjectPrefs((prefs) => ({ ...prefs, pinned: ['orca-oss'] }))
    const parsed = ReleasedUiUpdate.parse(set.mock.calls.at(-1)?.[0])
    expect(parsed.teamSidebarProjects?.pinned).toEqual(['orca-oss'])

    await act(async () => roots.splice(0).forEach((root) => root.unmount()))
    vi.resetModules()
    expect((await teamOpenAfterLoad()).open).toBe(true)
  })
})

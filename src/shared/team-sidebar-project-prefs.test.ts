import { describe, expect, it } from 'vitest'
import { normalizeTeamSidebarProjectPrefs } from './team-sidebar-project-prefs'

describe('normalizeTeamSidebarProjectPrefs', () => {
  it('keeps valid prefs as they are', () => {
    const prefs = { chip: 'active', hostId: 'runtime:m1', pinned: ['orca-oss'], othersOpen: true }

    expect(normalizeTeamSidebarProjectPrefs(prefs)).toEqual(prefs)
  })

  it('stays absent when nothing was saved', () => {
    expect(normalizeTeamSidebarProjectPrefs(undefined)).toBeUndefined()
    expect(normalizeTeamSidebarProjectPrefs(null)).toBeUndefined()
  })

  it('sets each bad field to its default and dedupes pins', () => {
    expect(
      normalizeTeamSidebarProjectPrefs({
        chip: 'everything',
        hostId: 7,
        pinned: ['a', 'a', 3, '', 'b'],
        othersOpen: 'yes'
      })
    ).toEqual({ chip: 'all', hostId: null, pinned: ['a', 'b'], othersOpen: false })
  })

  it('caps the pins a hand-edited file can hold', () => {
    const pinned = Array.from({ length: 300 }, (_, index) => `p${index}`)

    expect(normalizeTeamSidebarProjectPrefs({ pinned })?.pinned).toHaveLength(200)
  })
})

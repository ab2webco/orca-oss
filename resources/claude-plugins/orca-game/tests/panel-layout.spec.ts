import { describe, expect, it } from 'vitest'

import {
  DEFAULT_FLEET_LAYOUT,
  PANEL_LAYOUT_VERSION,
  fleetLayoutOf,
  projectKeyOf
} from '../hooks/panel-layout'

const stored = (fleet: unknown, extra: Record<string, unknown> = {}) => ({
  version: PANEL_LAYOUT_VERSION,
  projects: { 'repo-1': { fleet } },
  ...extra
})

// Version 1 as the build before ORCA-773 wrote it: `hidden` listed what the Panel did not draw.
const VERSION_1_STORE = {
  version: 1,
  projects: {
    'repo-1': {
      fleet: {
        order: ['todo', 'team', 'review', 'reviews', 'actions'],
        collapsed: ['todo'],
        hidden: ['review']
      }
    },
    'repo-2': {
      fleet: { order: ['team', 'review', 'reviews', 'todo', 'actions'], collapsed: [], hidden: [] }
    }
  }
}

describe('panel layout', () => {
  it('shows Team and My PRs by default', () => {
    expect(DEFAULT_FLEET_LAYOUT).toEqual({
      order: ['team', 'review', 'reviews', 'todo', 'actions', 'metrics'],
      collapsed: [],
      shown: ['team', 'reviews']
    })
    expect(fleetLayoutOf(undefined, 'repo-1')).toEqual(DEFAULT_FLEET_LAYOUT)
  })

  it('keys a layout by the repo of the worktree, so every worktree of a project shares it', () => {
    expect(projectKeyOf('repo-1::/w/a')).toBe('repo-1')
    expect(projectKeyOf('repo-1::/w/b')).toBe('repo-1')
    expect(projectKeyOf(undefined)).toBe('default')
    expect(projectKeyOf('')).toBe('default')
  })

  it('falls back to the default for a corrupt value or one from a newer build', () => {
    for (const value of [null, 'x', 7, [], { version: 'one' }, { version: 2, projects: [] }]) {
      expect(fleetLayoutOf(value, 'repo-1')).toEqual(DEFAULT_FLEET_LAYOUT)
    }
    const newer = { ...stored({ order: ['todo'], collapsed: ['todo'], shown: [] }), version: 3 }
    expect(fleetLayoutOf(newer, 'repo-1')).toEqual(DEFAULT_FLEET_LAYOUT)
  })

  it('drops unknown sections and puts a missing one back after its default predecessor', () => {
    const value = stored({
      order: ['todo', 'quests', 'team', 'todo'],
      collapsed: ['todo', 'quests', 5],
      shown: 'team'
    })
    expect(fleetLayoutOf(value, 'repo-1')).toEqual({
      order: ['todo', 'actions', 'metrics', 'team', 'review', 'reviews'],
      collapsed: ['todo'],
      shown: ['team', 'reviews']
    })
  })

  it('a section a later build adds is ordered but not shown', () => {
    const value = stored({ order: ['team'], collapsed: [], shown: ['team'] })
    const layout = fleetLayoutOf(value, 'repo-1')
    expect(layout.shown).toEqual(['team'])
    expect(layout.order).toEqual(['team', 'review', 'reviews', 'todo', 'actions', 'metrics'])
  })

  it('reads a version 1 layout and keeps every section it showed, and only those', () => {
    expect(fleetLayoutOf(VERSION_1_STORE, 'repo-1')).toEqual({
      order: ['todo', 'team', 'review', 'reviews', 'actions', 'metrics'],
      collapsed: ['todo'],
      shown: ['todo', 'team', 'reviews', 'actions']
    })
    expect(fleetLayoutOf(VERSION_1_STORE, 'repo-2').shown).toEqual([
      'team',
      'review',
      'reviews',
      'todo',
      'actions'
    ])
    expect(fleetLayoutOf(VERSION_1_STORE, 'repo-3')).toEqual(DEFAULT_FLEET_LAYOUT)
  })

  it('reads a value written before versions as version 1', () => {
    const legacy = {
      projects: { 'repo-1': { fleet: { order: [], collapsed: ['team'], hidden: [] } } }
    }
    expect(fleetLayoutOf(legacy, 'repo-1').collapsed).toEqual(['team'])
  })
})

import { describe, expect, it } from 'vitest'
import {
  railEntryPinPatch,
  railEntryPinned,
  type RailPinSettings
} from './team-sidebar-rail-entries'

const DEFAULTS: RailPinSettings = {
  showTasksButton: true,
  showAutomationsButton: true,
  showArtifactsButton: false,
  showMobileButton: true
}

describe('railEntryPinned', () => {
  it('pins the core views by default and leaves extras in the More menu', () => {
    for (const id of [
      'team',
      'workspaces',
      'search',
      'tasks',
      'automations',
      'mobile',
      'dashboard',
      'settings'
    ]) {
      expect(railEntryPinned(id, DEFAULTS), id).toBe(true)
    }
    for (const id of ['artifacts', 'plugin:worklog']) {
      expect(railEntryPinned(id, DEFAULTS), id).toBe(false)
    }
  })

  it('uses the same defaults before anything is saved', () => {
    expect(railEntryPinned('automations', {})).toBe(true)
    expect(railEntryPinned('tasks', {})).toBe(true)
    expect(railEntryPinned('artifacts', {})).toBe(false)
    expect(railEntryPinned('team', {})).toBe(true)
  })

  it('reads the existing per-entry switches the app menu and Settings already write', () => {
    expect(railEntryPinned('automations', { ...DEFAULTS, showAutomationsButton: false })).toBe(
      false
    )
    expect(railEntryPinned('artifacts', { ...DEFAULTS, showArtifactsButton: true })).toBe(true)
    expect(railEntryPinned('tasks', { ...DEFAULTS, showTasksButton: false })).toBe(false)
  })

  it('lets Team and Settings be removed too', () => {
    const settings = { ...DEFAULTS, railEntries: { hidden: ['team', 'settings'] } }
    expect(railEntryPinned('team', settings)).toBe(false)
    expect(railEntryPinned('settings', settings)).toBe(false)
    expect(railEntryPinned('workspaces', settings)).toBe(true)
  })
})

describe('railEntryPinPatch', () => {
  it('round-trips every kind of entry through the settings it writes', () => {
    let settings: RailPinSettings = { ...DEFAULTS }
    for (const id of ['team', 'tasks', 'automations', 'mobile', 'dashboard', 'settings']) {
      settings = { ...settings, ...railEntryPinPatch(id, false, settings) }
      expect(railEntryPinned(id, settings), `${id} removed`).toBe(false)
      settings = { ...settings, ...railEntryPinPatch(id, true, settings) }
      expect(railEntryPinned(id, settings), `${id} restored`).toBe(true)
    }
    for (const id of ['artifacts', 'plugin:worklog']) {
      settings = { ...settings, ...railEntryPinPatch(id, true, settings) }
      expect(railEntryPinned(id, settings), `${id} pinned`).toBe(true)
      settings = { ...settings, ...railEntryPinPatch(id, false, settings) }
      expect(railEntryPinned(id, settings), `${id} unpinned`).toBe(false)
    }
  })

  it('touches only its own entry', () => {
    const settings = { ...DEFAULTS, railEntries: { hidden: ['search'], pinned: ['plugin:a'] } }
    const patch = railEntryPinPatch('team', false, settings)
    expect(patch).toEqual({ railEntries: { hidden: ['search', 'team'], pinned: ['plugin:a'] } })
    expect(railEntryPinPatch('plugin:b', true, settings)).toEqual({
      railEntries: { hidden: ['search'], pinned: ['plugin:a', 'plugin:b'] }
    })
  })
})

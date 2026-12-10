import { describe, expect, it } from 'vitest'
import { teamSidebarHostLabeler } from './team-sidebar-host-label'

describe('teamSidebarHostLabeler', () => {
  it('names a paired host by its registry label, not its id', () => {
    const label = teamSidebarHostLabeler([{ id: 'runtime:d61db3ec', label: 'M1' }], (id) => id)
    expect(label('runtime:d61db3ec')).toBe('M1')
  })

  it('falls back for a host the registry does not list', () => {
    const label = teamSidebarHostLabeler([], (id) => `fallback ${id}`)
    expect(label('ssh:box')).toBe('fallback ssh:box')
  })
})

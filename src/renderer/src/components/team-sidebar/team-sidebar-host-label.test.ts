import { describe, expect, it } from 'vitest'
import { i18n } from '@/i18n/i18n'
import { teamSidebarHostLabeler, teamSidebarLocalHostLabel } from './team-sidebar-host-label'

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

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Electron/43'
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) Electron/43'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Electron/43'

describe('teamSidebarLocalHostLabel', () => {
  // Why (ORCA-1783): "Este equipo" beside a Team reads as "this team" in Spanish.
  it('names this machine by its platform, in English and Spanish, never "Este equipo"', async () => {
    expect([MAC, LINUX, WINDOWS].map(teamSidebarLocalHostLabel)).toEqual([
      'This Mac',
      'This computer',
      'This computer'
    ])
    await i18n.changeLanguage('es')
    try {
      const spanish = [MAC, LINUX, WINDOWS].map(teamSidebarLocalHostLabel)
      expect(spanish).toEqual(['Esta Mac', 'Esta computadora', 'Esta computadora'])
      expect(spanish.join(' ')).not.toMatch(/equipo/i)
    } finally {
      await i18n.changeLanguage('en')
    }
  })
})

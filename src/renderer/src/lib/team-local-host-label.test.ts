import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '@/i18n/i18n'
import { teamHostText } from '@/components/team-panel/team-card-text'
import { teamLocalHostLabel } from './team-local-host-label'

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Electron/43'

describe('this machine in Team views', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en')
  })

  // Why (ORCA-1783): the scene and the Team panel said "Este equipo", which reads as "this team".
  it('reads This Mac or This computer in Spanish too, never "Este equipo"', async () => {
    await i18n.changeLanguage('es')
    expect(teamLocalHostLabel(MAC)).toBe('Esta Mac')
    expect(teamHostText({ kind: 'local' })).toBe('Esta computadora')
    expect(teamHostText({ kind: 'local' }, 'Studio')).toBe('Studio')
  })
})

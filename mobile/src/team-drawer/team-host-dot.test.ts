import { describe, expect, it } from 'vitest'
import type { TeamMachine } from '../../../src/shared/team-panel-model-types'
import { teamHostDotRoleOf } from './team-host-dot'

const machine = (status: TeamMachine['status'], kind: 'ok' | 'unreachable' = 'ok') =>
  ({ status, reading: { kind } }) as unknown as TeamMachine

describe('teamHostDotRoleOf', () => {
  it('is green for an online host, even with idle or working members', () => {
    expect(teamHostDotRoleOf(machine('idle'), [])).toBe('info')
    expect(teamHostDotRoleOf(machine('working'), [])).toBe('info')
  })
  it('is amber for a loaded host', () => {
    expect(teamHostDotRoleOf(machine('idle'), ['busy'])).toBe('warning')
  })
  it('is grey for an offline host', () => {
    expect(teamHostDotRoleOf(machine('closed', 'unreachable'), [])).toBe('idle')
  })
})

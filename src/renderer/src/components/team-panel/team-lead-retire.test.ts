import { describe, expect, it, vi } from 'vitest'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, values?: Record<string, string>) =>
    fallback.replace('{{value}}', values?.value ?? '')
}))
vi.mock('@/runtime/runtime-rpc-client', () => ({ callRuntimeRpc: vi.fn() }))

import { retireTeamLead, teamLeadRetireFailureOf } from './team-lead-retire'

const TARGET = { kind: 'local' } as const

describe('retireTeamLead (ORCA-1479)', () => {
  it('sends the key it is given and reads a retire', async () => {
    const call = vi.fn(async () => ({ retired: true, project: 'orca-oss' }))

    await expect(retireTeamLead(TARGET, { worktreeId: 'wt-1' }, call)).resolves.toEqual({
      kind: 'retired'
    })
    expect(call).toHaveBeenCalledWith(TARGET, 'game.leadRetire', { worktreeId: 'wt-1' })
  })

  it.each(['running', 'restoring', 'not_found', 'ambiguous'] as const)(
    'reads a %s refusal, which keeps the lead',
    async (reason) => {
      const answer = await retireTeamLead(TARGET, { lead: 'term_a' }, async () => ({
        retired: false,
        reason
      }))
      expect(answer).toEqual({ kind: 'refused', reason })
      expect(teamLeadRetireFailureOf(answer)).toBeTruthy()
    }
  )

  it('names an older host, and a failed call, without retiring', async () => {
    const older = Object.assign(new Error('no'), { code: 'method_not_found' })
    const unsupported = await retireTeamLead(TARGET, { lead: 'a' }, async () => {
      throw older
    })
    expect(unsupported.kind).toBe('unsupported')
    const failed = await retireTeamLead(TARGET, { lead: 'a' }, async () => {
      throw new Error('socket closed')
    })
    expect(teamLeadRetireFailureOf(failed)).toBe('Could not retire the lead: socket closed')
    expect(teamLeadRetireFailureOf({ kind: 'retired' })).toBeNull()
  })
})

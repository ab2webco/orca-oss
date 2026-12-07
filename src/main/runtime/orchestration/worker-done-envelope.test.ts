import { describe, expect, it } from 'vitest'
import { MAX_ENVELOPE_CORRECTION_ATTEMPTS, parseWorkerDoneEnvelope } from './worker-done-envelope'

const VALID = {
  status: 'success',
  summary: 'Added the envelope schema.',
  artifacts: [{ kind: 'pr', ref: 'https://github.com/org/repo/pull/1' }],
  verification: [
    {
      claim: 'runtime rejects a bad envelope',
      evidence: 'orca orchestration send returned invalid_envelope',
      level: 'live'
    }
  ],
  outOfScopeWrites: [],
  notesForNextAgent: 'Federated correction rounds are one-way.'
}

describe('worker_done envelope schema', () => {
  it('accepts a complete envelope and fills the optional collections', () => {
    const parsed = parseWorkerDoneEnvelope({
      status: 'blocked',
      summary: 'Cannot reach the staging host.'
    })
    expect(parsed).toEqual({
      ok: true,
      envelope: {
        status: 'blocked',
        summary: 'Cannot reach the staging host.',
        artifacts: [],
        verification: [],
        outOfScopeWrites: [],
        notesForNextAgent: ''
      }
    })
  })

  it('accepts the full shape', () => {
    expect(parseWorkerDoneEnvelope(VALID).ok).toBe(true)
  })

  it('rejects a missing envelope', () => {
    const parsed = parseWorkerDoneEnvelope(undefined)
    expect(parsed).toMatchObject({ ok: false })
    expect(parsed.ok === false && parsed.errors[0]).toContain('envelope: missing')
  })

  it.each([
    ['banana', 'status'],
    ['', 'status']
  ])('rejects status %s', (status, field) => {
    const parsed = parseWorkerDoneEnvelope({ ...VALID, status })
    expect(parsed.ok).toBe(false)
    expect(parsed.ok === false && parsed.errors.join(' ')).toContain(field)
  })

  it('rejects an empty summary', () => {
    const parsed = parseWorkerDoneEnvelope({ ...VALID, summary: '   ' })
    expect(parsed.ok === false && parsed.errors).toContain('summary: summary must not be empty')
  })

  // Why: the ticket's core rule — a green report with an unverified claim is
  // exactly the failure this envelope exists to catch.
  it('rejects success carrying an unlabeled level "none" claim', () => {
    const parsed = parseWorkerDoneEnvelope({
      ...VALID,
      verification: [
        ...VALID.verification,
        { claim: 'rollback works', evidence: '', level: 'none' }
      ]
    })
    expect(parsed.ok === false && parsed.errors.join(' ')).toContain(
      'status "success" cannot carry an unlabeled claim with level "none"'
    )
  })

  it.each(['inferred', 'guess'])(
    'accepts a success beside a level "none" claim labeled %s',
    (basis) => {
      expect(
        parseWorkerDoneEnvelope({
          ...VALID,
          verification: [
            ...VALID.verification,
            { claim: 'the cause is a token-only account', evidence: '', level: 'none', basis }
          ]
        }).ok
      ).toBe(true)
    }
  )

  // Why (ORCA-1597): a report without a measured line is flagged before it settles.
  it.each([
    ['looks right to me', false],
    ['the PR check is green', false],
    ['npm test', true],
    ['run `pnpm check` clean', true],
    ['src/shared/a.ts', true],
    ['12 passed', true]
  ])('measured evidence %j names a command, a path or a number: %s', (evidence, ok) => {
    const parsed = parseWorkerDoneEnvelope({
      ...VALID,
      verification: [{ claim: 'it works', evidence, level: 'unit' }]
    })
    expect(parsed.ok).toBe(ok)
    if (!ok) {
      expect(parsed.ok === false && parsed.errors.join(' ')).toContain(
        'requires a measured claim (level live or unit) whose evidence names a command, a path or a number'
      )
    }
  })

  it.each([
    [{ level: 'none', basis: 'measured' }, 'basis "measured" needs level live or unit'],
    [{ level: 'unit', basis: 'inferred' }, 'level "unit" is measured'],
    [{ level: 'none', basis: 'hunch' }, 'basis must be one of measured|inferred|guess']
  ])('rejects a claim whose basis contradicts its level: %j', (fields, message) => {
    const parsed = parseWorkerDoneEnvelope({
      ...VALID,
      status: 'blocked',
      verification: [{ claim: 'it works', evidence: 'npm test', ...fields }]
    })
    expect(parsed.ok === false && parsed.errors.join(' ')).toContain(message)
  })

  it('accepts a level "none" claim when the status is not success', () => {
    expect(
      parseWorkerDoneEnvelope({
        ...VALID,
        status: 'blocked',
        verification: [{ claim: 'rollback works', evidence: '', level: 'none' }]
      }).ok
    ).toBe(true)
  })

  it('rejects success with no verification at all', () => {
    const parsed = parseWorkerDoneEnvelope({ ...VALID, verification: [] })
    expect(parsed.ok === false && parsed.errors.join(' ')).toContain(
      'requires at least one verification claim'
    )
  })

  it('rejects a live or unit claim with no evidence', () => {
    const parsed = parseWorkerDoneEnvelope({
      ...VALID,
      verification: [{ claim: 'tests pass', evidence: '  ', level: 'unit' }]
    })
    expect(parsed.ok === false && parsed.errors.join(' ')).toContain('requires evidence')
  })

  it('rejects an unknown artifact kind', () => {
    const parsed = parseWorkerDoneEnvelope({
      ...VALID,
      artifacts: [{ kind: 'screenshot', ref: 'a.png' }]
    })
    expect(parsed.ok === false && parsed.errors.join(' ')).toContain('artifacts[0].kind')
  })

  // Why: a silently-dropped field reads to the coordinator as "nothing to
  // report", so a typo has to name the field it meant.
  it('rejects snake_case keys and names the camelCase field', () => {
    const parsed = parseWorkerDoneEnvelope({
      status: 'blocked',
      summary: 'Stopped early.',
      out_of_scope_writes: ['src/other.ts'],
      notes_for_next_agent: 'read the report'
    })
    expect(parsed.ok === false && parsed.errors.join(' ')).toContain(
      'out_of_scope_writes (use outOfScopeWrites)'
    )
    expect(parsed.ok === false && parsed.errors.join(' ')).toContain(
      'notes_for_next_agent (use notesForNextAgent)'
    )
  })

  it('caps in-session correction at two attempts', () => {
    expect(MAX_ENVELOPE_CORRECTION_ATTEMPTS).toBe(2)
  })
})

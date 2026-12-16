import { describe, expect, it } from 'vitest'
import {
  LEAD_START_TIMEOUT_MS,
  accountCheckOf,
  leadCheckOf,
  onboardingReady,
  projectCheckOf,
  trackerCheckOf
} from './onboarding-checks'

const row = (id: string, disabled: 'limited' | 'signed-out' | null = null) => ({
  id,
  email: `${id}@example.com`,
  disabled,
  inUseBy: [],
  otherModel: false,
  usedPercent: null,
  sessionPercent: null,
  weeklyPercent: null
})

describe('projectCheckOf', () => {
  it('fails with no project, then with no open workspace, and passes with both', () => {
    expect(projectCheckOf({ repoCount: 0, activeWorktreeId: null })).toEqual({
      kind: 'fail',
      reason: 'no-project'
    })
    expect(projectCheckOf({ repoCount: 1, activeWorktreeId: null })).toEqual({
      kind: 'fail',
      reason: 'no-workspace'
    })
    expect(projectCheckOf({ repoCount: 1, activeWorktreeId: 'wt' }).kind).toBe('ok')
  })
})

describe('accountCheckOf', () => {
  it('is checking until the accounts are read, and never green on an unreadable read', () => {
    expect(accountCheckOf({ kind: 'direct', accountId: null, known: false })).toEqual({
      kind: 'checking'
    })
    expect(accountCheckOf('unreadable')).toEqual({ kind: 'unknown' })
  })

  it('passes with the system login or a usable account, and fails on a blocked only account', () => {
    expect(accountCheckOf({ kind: 'direct', accountId: null, known: true }).kind).toBe('ok')
    expect(accountCheckOf({ kind: 'blocked', accountId: 'a', reason: 'signed-out' })).toEqual({
      kind: 'fail',
      reason: 'signed-out'
    })
    expect(accountCheckOf({ kind: 'blocked', accountId: 'a', reason: 'limited' })).toEqual({
      kind: 'fail',
      reason: 'limited'
    })
  })

  it('passes a picker with one usable account and fails one where none can launch', () => {
    expect(
      accountCheckOf({ kind: 'pick', rows: [row('a', 'limited'), row('b')], preselectedId: 'b' })
        .kind
    ).toBe('ok')
    expect(
      accountCheckOf({
        kind: 'pick',
        rows: [row('a', 'limited'), row('b', 'signed-out')],
        preselectedId: null
      })
    ).toEqual({ kind: 'fail', reason: 'no-usable-account' })
  })
})

describe('trackerCheckOf', () => {
  it('reads no tracker as a neutral pass, a connected one as green and a signed-out one as red', () => {
    expect(trackerCheckOf({ provider: null, connection: 'unknown' })).toEqual({
      kind: 'ok',
      detail: 'none'
    })
    expect(trackerCheckOf({ provider: 'plane', connection: 'connected' })).toEqual({
      kind: 'ok',
      detail: 'plane'
    })
    expect(trackerCheckOf({ provider: 'linear', connection: 'disconnected' })).toEqual({
      kind: 'fail',
      reason: 'tracker-signed-out'
    })
    expect(trackerCheckOf({ provider: 'jira', connection: 'checking' })).toEqual({
      kind: 'checking'
    })
    expect(trackerCheckOf({ provider: 'gitlab', connection: 'unknown' })).toEqual({
      kind: 'unknown'
    })
  })
})

describe('leadCheckOf', () => {
  const base = { hasLead: false, hasWorkspace: true, startedAt: null, now: 1_000_000 }

  it('is green once a lead runs, whatever was clicked before', () => {
    expect(leadCheckOf({ ...base, hasLead: true, startedAt: 10 }).kind).toBe('ok')
  })

  it('asks to start when none runs, and fails with no workspace to start it in', () => {
    expect(leadCheckOf(base)).toEqual({ kind: 'todo' })
    expect(leadCheckOf({ ...base, hasWorkspace: false })).toEqual({
      kind: 'fail',
      reason: 'no-workspace'
    })
  })

  it('waits after Start, then fails when no lead shows within the timeout', () => {
    expect(leadCheckOf({ ...base, startedAt: base.now - 1_000 })).toEqual({ kind: 'checking' })
    expect(leadCheckOf({ ...base, startedAt: base.now - LEAD_START_TIMEOUT_MS - 1 })).toEqual({
      kind: 'fail',
      reason: 'lead-did-not-start'
    })
  })
})

describe('onboardingReady', () => {
  it('is ready only when every check passed', () => {
    const ok = { kind: 'ok', detail: null } as const
    expect(onboardingReady([ok, ok, ok, ok])).toBe(true)
    expect(onboardingReady([ok, { kind: 'unknown' }, ok, ok])).toBe(false)
    expect(onboardingReady([ok, ok, ok, { kind: 'todo' }])).toBe(false)
  })
})

describe('leadCheckOf with the project lead on another host (ORCA-1783)', () => {
  const base = { hasLead: false, hasWorkspace: true, startedAt: null, now: 0 }

  it('reads green with the host it runs on, so no second lead is offered', () => {
    expect(leadCheckOf({ ...base, leadElsewhere: 'mac-mini' })).toEqual({
      kind: 'ok',
      detail: 'mac-mini'
    })
  })

  it('a host that did not answer is a check it could not make, never a Start', () => {
    expect(leadCheckOf({ ...base, leadUnread: true })).toEqual({ kind: 'unknown' })
    expect(leadCheckOf(base)).toEqual({ kind: 'todo' })
  })
})

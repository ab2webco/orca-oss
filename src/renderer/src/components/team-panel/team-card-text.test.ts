import { describe, expect, it, vi } from 'vitest'
import {
  teamConditionText,
  teamHostText,
  teamLeadLiveText,
  teamLiveText,
  teamModelCreditText,
  teamModelText,
  teamPhaseText,
  teamAgeText,
  teamStatusGlyph,
  teamStatusTone,
  teamUsageBarClass,
  teamBranchParts,
  teamTicketBesideName
} from './team-card-text'

describe('teamTicketBesideName', () => {
  const ticket = { identifier: 'E2E-801' } as Parameters<typeof teamTicketBesideName>[0]['ticket']

  // Why: 'Merlin · E2E-801' carried its ticket again beneath, once the row wrapped at 390.
  it('shows the ticket once when the shown name already carries it', () => {
    expect(teamTicketBesideName({ name: 'Merlin · E2E-801', ticket }, true)).toBeNull()
    expect(teamTicketBesideName({ name: 'E2E-801', ticket }, true)).toBeNull()
  })

  it('shows the ticket beside a name without it, or when the name is hidden', () => {
    expect(teamTicketBesideName({ name: 'Merlin', ticket }, true)).toBe('E2E-801')
    expect(teamTicketBesideName({ name: 'Merlin · E2E-801', ticket }, false)).toBe('E2E-801')
  })
})

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ''))
}))

describe('teamLeadLiveText', () => {
  it("prefixes what a working lead does with V30's verb, and leaves every other line alone", () => {
    expect(
      teamLeadLiveText({ kind: 'tool', tool: 'Read', detail: 'game-state.ts' }, 'working')
    ).toBe('Orchestrating · Read · game-state.ts')
    expect(teamLeadLiveText(null, 'working')).toBe('Working')
    expect(
      teamLeadLiveText({ kind: 'question', text: 'Merge #923 now?', options: ['Yes'] }, 'waiting')
    ).toBe('Merge #923 now?')
    expect(teamLeadLiveText({ kind: 'tool', tool: 'Read', detail: null }, 'idle')).toBe('Read')
  })
})

describe('teamLiveText tool labels', () => {
  it('reads a bare tool name as words, and keeps the tool beside its detail', () => {
    expect(teamLiveText({ kind: 'tool', tool: 'PushNotification', detail: null }, 'working')).toBe(
      'Push notification'
    )
    expect(
      teamLiveText({ kind: 'tool', tool: 'mcp__plane__list_states', detail: null }, 'working')
    ).toBe('List states')
    expect(
      teamLiveText({ kind: 'tool', tool: 'Bash', detail: 'gh pr checks 924' }, 'working')
    ).toBe('Bash · gh pr checks 924')
  })

  it('names the tool on every row, as V28 soloNow does', () => {
    expect(
      teamLiveText({ kind: 'tool', tool: 'Bash', detail: 'gh pr checks 912' }, 'working')
    ).toBe('Bash · gh pr checks 912')
    expect(teamLiveText({ kind: 'tool', tool: 'Bash', detail: null }, 'working')).toBe('Bash')
  })

  it('leaves questions and links to the shared text', () => {
    expect(
      teamLiveText({ kind: 'question', text: 'Merge #923 now?', options: ['Yes'] }, 'waiting')
    ).toBe('Merge #923 now?')
    expect(teamLiveText(null, 'working')).toBe('Working')
  })
})

describe('teamLiveText', () => {
  // Why (ORCA-1129): a team card showed a bare command, unlike every other tool label.
  it("names a command's tool on a team card too, and the tool alone without detail", () => {
    expect(teamLiveText({ kind: 'tool', tool: 'Bash', detail: 'gh pr view 923' }, 'working')).toBe(
      'Bash · gh pr view 923'
    )
    expect(teamLiveText({ kind: 'tool', tool: 'Bash', detail: null }, 'working')).toBe('Bash')
  })

  it('never names the question tool on a card', () => {
    expect(teamLiveText({ kind: 'tool', tool: 'AskUserQuestion', detail: null }, 'working')).toBe(
      'Waiting for you'
    )
  })

  it('shows a question as written', () => {
    expect(
      teamLiveText({ kind: 'question', text: 'Merge #923 now?', options: ['Yes'] }, 'waiting')
    ).toBe('Merge #923 now?')
  })

  it('names the linked item an MCP call opened', () => {
    expect(
      teamLiveText(
        { kind: 'link', name: 'Plane', id: 'ORCA-1047', url: 'https://x.test', running: true },
        'working'
      )
    ).toBe('Plane · ORCA-1047')
  })

  it('falls back to the condition word with no live action', () => {
    expect(teamLiveText(null, 'limited')).toBe('Usage limit reached')
    expect(teamLiveText(null, 'waiting')).toBe('Waiting for you')
  })
})

describe('card words', () => {
  it('has a word for every condition', () => {
    const conditions = [
      'working',
      'waiting',
      'idle',
      'done',
      'starting',
      'queued',
      'paused',
      'asleep',
      'limited',
      'loggedOut',
      'unreachable',
      'gone',
      'startFailed'
    ] as const
    const words = conditions.map(teamConditionText)
    expect(new Set(words).size).toBe(conditions.length)
  })

  it('names the phase the member is in', () => {
    expect(teamPhaseText('code')).toBe('Coding')
    expect(teamPhaseText('pr')).toBe('In PR')
  })

  it('says Merged, not Merging, once the PR has merged', () => {
    expect(teamPhaseText('merge', 'merged')).toBe('Merged')
    expect(teamPhaseText('merge', 'open')).toBe('Merging')
    expect(teamPhaseText('merge')).toBe('Merging')
  })

  it('joins model and effort, and drops a missing effort', () => {
    expect(teamModelText({ label: 'Opus 5.5', effort: 'high', source: 'session' })).toBe(
      'Opus 5.5 · high'
    )
    expect(teamModelText({ label: 'Opus 5.5', effort: null, source: 'launch' })).toBe('Opus 5.5')
    expect(teamModelText(null)).toBeNull()
  })

  it("leads with the session's own model when Jev's router moved it", () => {
    expect(
      teamModelText({
        label: 'Opus 5.5',
        effort: 'high',
        source: 'session',
        credit: { by: 'advisor', from: 'Sonnet 5.5', reason: 'code floor (Jev: code)' }
      })
    ).toBe('Sonnet 5.5 → Opus 5.5 · high')
  })

  it('credits Jev with its reason, and nobody where no router is known', () => {
    const model = { label: 'Opus 5.5', effort: 'high', source: 'session' } as const
    expect(
      teamModelCreditText({
        ...model,
        credit: { by: 'advisor', from: 'Sonnet 5.5', reason: 'code floor (Jev: code)' }
      })
    ).toBe('code floor (Jev: code)')
    expect(
      teamModelCreditText({ ...model, credit: { by: 'advisor', from: null, reason: 'lowered' } })
    ).toBe('lowered (Jev)')
    expect(
      teamModelCreditText({ ...model, credit: { by: 'advisor', from: null, reason: null } })
    ).toBe('Chosen by Jev')
    expect(teamModelCreditText(model)).toBeNull()
    expect(teamModelCreditText(null)).toBeNull()
  })

  it('names the host', () => {
    // Why (ORCA-1149): the owner reads the local machine as 'This computer', not 'local'.
    expect(teamHostText({ kind: 'local' })).toBe('This computer')
    expect(teamHostText({ kind: 'local' }, 'Studio')).toBe('Studio')
    expect(teamHostText({ kind: 'local' }, '  ')).toBe('This computer')
    expect(
      teamHostText({ kind: 'remote', name: 'imac', environmentId: 'env', reachable: true })
    ).toBe('imac')
  })

  it('maps each status to its colour tone', () => {
    expect(teamStatusTone('attention')).toBe('attention')
    expect(teamStatusTone('risk')).toBe('warning')
    expect(teamStatusTone('working')).toBe('info')
    expect(teamStatusTone('done')).toBe('success')
    expect(teamStatusTone('idle')).toBe('idle')
    // Why: a closed session is no call to act, and a failed start is, but is no question for you.
    expect(teamStatusTone('closed')).toBe('idle')
    expect(teamStatusTone('failed')).toBe('attention')
  })

  it('marks only needs-you with a question, a failure and a closed session each its own way', () => {
    expect(teamStatusGlyph('attention')).toBe('question')
    expect(teamStatusGlyph('failed')).toBe('alert')
    expect(teamStatusGlyph('closed')).toBe('closed')
    expect(teamStatusGlyph('working')).toBe('spinner')
    expect(teamStatusGlyph('risk')).toBe('dot')
    expect(teamStatusGlyph('done')).toBe('dot')
    expect(teamStatusGlyph('idle')).toBe('dot')
  })

  it('reads an age short, as V28 does', () => {
    const now = 10 * 86_400_000
    expect(teamAgeText(now - 20_000, now)).toBe('now')
    expect(teamAgeText(now - 10 * 60_000, now)).toBe('10 min')
    expect(teamAgeText(now - 13 * 3_600_000, now)).toBe('13 h')
    expect(teamAgeText(now - 3 * 86_400_000, now)).toBe('3 d')
  })
})

describe('teamUsageBarClass', () => {
  it('stays quiet until the window runs low, warns, and turns to a softened attention near the end', () => {
    expect([0, 59, 60, 89, 90, 100].map((used) => teamUsageBarClass(used).fill)).toEqual([
      'bg-status-idle',
      'bg-status-idle',
      'bg-status-warning',
      'bg-status-warning',
      'bg-status-attention/70',
      'bg-status-attention/70'
    ])
  })

  it('draws the track as a lighter step of the fill, so the state reads across the whole bar', () => {
    expect([0, 60, 90].map((used) => teamUsageBarClass(used).track)).toEqual([
      'bg-status-idle/20',
      'bg-status-warning/20',
      'bg-status-attention/15'
    ])
  })
})

describe('teamBranchParts', () => {
  it('keeps the part from the ticket on, so a cut drops the owner prefix first', () => {
    expect(teamBranchParts('fabolivark/netsa-121-sso-sign-in')).toEqual({
      head: 'fabolivark/',
      tail: 'netsa-121-sso-sign-in'
    })
  })

  it('keeps the last path segment when the branch names no ticket', () => {
    expect(teamBranchParts('fabolivark/fix-panel')).toEqual({
      head: 'fabolivark/',
      tail: 'fix-panel'
    })
    expect(teamBranchParts('main')).toEqual({ head: '', tail: 'main' })
  })
})

import { describe, expect, it } from 'vitest'
import {
  ROTATION_BUDGET_MS,
  rotateGameLead,
  type GameLeadRotationDeps
} from './orchestrator-game-lead-rotation'

const RULE = '─'.repeat(40)
const claudeScreen = (typed: string) => [
  '● Done.',
  '',
  RULE,
  `❯ ${typed}`,
  RULE,
  '  ? for shortcuts'
]

/** An Orca host: the old lead's screens in order (the last repeats), and the new lead registering after `registersAfter` reads. */
function host(opts: {
  screens: (string[] | Error)[]
  registersAfter?: number
  submitFails?: boolean
  /** How long the new tab takes to take its prompt. */
  submitMs?: number
}) {
  const events: string[] = []
  const clock = { now: 0 }
  const screens = [...opts.screens]
  let reads = 0
  const deps: GameLeadRotationDeps = {
    tailOf: async () => {
      const screen = screens.length > 1 ? screens.shift()! : screens[0]
      if (screen instanceof Error) {
        throw screen
      }
      return screen
    },
    launch: async (accountId) => {
      events.push(accountId ? `launch on ${accountId}` : 'launch')
      return 'term_new'
    },
    accountOf: async () => null,
    submit: async (handle) => {
      clock.now += opts.submitMs ?? 0
      if (opts.submitFails) {
        throw new Error('the new lead tab never reached an idle Claude')
      }
      events.push(`submit ${handle}`)
    },
    liveLead: async () => {
      if (!events.includes('submit term_new') || ++reads <= (opts.registersAfter ?? 0)) {
        return 'term_old'
      }
      if (!events.includes('registered')) {
        events.push('registered')
      }
      return 'term_new'
    },
    close: async (handle) => {
      events.push(`close ${handle}`)
    },
    afterAnswer: (close) => {
      events.push('answer')
      answered.push(close)
    },
    tellOwner: async (line) => {
      events.push(`owner: ${line}`)
      return true
    },
    now: () => clock.now,
    sleep: async (ms) => {
      clock.now += ms
    }
  }
  const answered: (() => Promise<void>)[] = []
  return { deps, events, answered, clock }
}

describe('orca game rotate-lead on the host (ORCA-1338)', () => {
  it('closes the old lead only after the new one registered', async () => {
    const { deps, events, answered } = host({ screens: [claudeScreen('')], registersAfter: 3 })

    await expect(rotateGameLead('term_old', deps)).resolves.toEqual({
      rotated: true,
      lead: 'term_new',
      closed: 'term_old'
    })
    expect(events).toEqual(['launch', 'submit term_new', 'registered', 'answer'])

    await Promise.all(answered.map((close) => close()))
    expect(events).toEqual(['launch', 'submit term_new', 'registered', 'answer', 'close term_old'])
  })

  it('leaves the old pane open until its CLI has the answer (ORCA-1580)', async () => {
    const { deps, events } = host({ screens: [claudeScreen('')] })

    await rotateGameLead('term_old', deps)

    expect(events).not.toContain('close term_old')
  })

  it('refuses, opening nothing, while text is typed in the old lead', async () => {
    const { deps, events } = host({ screens: [claudeScreen('please also check #1650')] })

    await expect(rotateGameLead('term_old', deps)).resolves.toEqual({
      rotated: false,
      reason: 'unsent',
      lead: null
    })
    expect(events).toEqual([])
  })

  it('keeps the old pane open when text is typed in it while the new lead starts', async () => {
    const { deps, events } = host({ screens: [claudeScreen(''), claudeScreen('wait')] })

    await expect(rotateGameLead('term_old', deps)).resolves.toEqual({
      rotated: false,
      reason: 'unsent',
      lead: 'term_new'
    })
    expect(events).toEqual(['launch', 'submit term_new', 'registered'])
  })

  it('refuses when the old pane cannot be read', async () => {
    const { deps, events } = host({ screens: [new Error('pane gone')] })

    await expect(rotateGameLead('term_old', deps)).resolves.toMatchObject({
      rotated: false,
      reason: 'unreadable'
    })
    expect(events).toEqual([])
  })

  it('keeps the old lead and closes the new tab when the new one never registers', async () => {
    const { deps, events } = host({ screens: [claudeScreen('')], registersAfter: 1_000 })

    await expect(rotateGameLead('term_old', deps)).resolves.toEqual({
      rotated: false,
      reason: 'not-registered',
      lead: 'term_new',
      cause: 'not-registered',
      detail: 'did not become the lead within 150 s',
      ownerTold: true
    })
    expect(events).toEqual([
      'launch',
      'submit term_new',
      'close term_new',
      'owner: Orca could not start a fresh lead: the new tab term_new did not become the lead within 150 s. Orca closed that tab, and term_old keeps leading.'
    ])
  })

  it("answers inside the asking CLI's wait even when the new tab took long to take its prompt (ORCA-1607)", async () => {
    const { deps, clock } = host({
      screens: [claudeScreen('')],
      registersAfter: 1_000,
      submitMs: 110_000
    })

    await expect(rotateGameLead('term_old', deps)).resolves.toMatchObject({
      cause: 'not-registered'
    })
    // Why 180 s: the CLI's request timeout; an answer after it never reaches the lead.
    expect(clock.now).toBeLessThanOrEqual(ROTATION_BUDGET_MS)
    expect(ROTATION_BUDGET_MS).toBeLessThan(180_000)
  })

  it('closes the new tab at once when its prompt could not be submitted (ORCA-1580)', async () => {
    const { deps, events } = host({ screens: [claudeScreen('')], submitFails: true })

    await expect(rotateGameLead('term_old', deps)).resolves.toEqual({
      rotated: false,
      reason: 'not-registered',
      lead: 'term_new',
      cause: 'not-ready',
      detail: 'never took its prompt (the new lead tab never reached an idle Claude)',
      ownerTold: true
    })
    expect(events).toEqual([
      'launch',
      'close term_new',
      'owner: Orca could not start a fresh lead: the new tab term_new never took its prompt (the new lead tab never reached an idle Claude). Orca closed that tab, and term_old keeps leading.'
    ])
  })

  it('says the person was not told when the Inbox refused the notice (ORCA-1607)', async () => {
    const { deps } = host({ screens: [claudeScreen('')], submitFails: true })
    deps.tellOwner = async () => false

    await expect(rotateGameLead('term_old', deps)).resolves.toMatchObject({ ownerTold: false })
  })

  it('stops waiting and closes the new tab once the asking CLI disconnects (ORCA-1580)', async () => {
    const { deps, events } = host({ screens: [claudeScreen('')], registersAfter: 1_000 })
    const disconnect = new AbortController()
    let sleeps = 0
    deps.sleep = async () => {
      if (++sleeps === 3) {
        disconnect.abort()
      }
    }

    await expect(
      rotateGameLead('term_old', { ...deps, signal: disconnect.signal })
    ).resolves.toMatchObject({
      rotated: false,
      reason: 'not-registered',
      lead: 'term_new',
      detail: 'stopped waiting when the asking CLI disconnected'
    })
    expect(sleeps).toBe(3)
    expect(events.slice(0, 3)).toEqual(['launch', 'submit term_new', 'close term_new'])
  })
})

// ORCA-1837: a rotation opened the fresh lead on the default account and only said "Rotated".
describe('orca game rotate-lead and the Claude account', () => {
  const lead = { id: 'acct-lead', label: 'lead@example.com' }
  const fallback = { id: 'acct-default', label: 'default@example.com' }

  it("launches the fresh lead on the outgoing lead's account and says nothing more", async () => {
    const { deps, events } = host({ screens: [claudeScreen('')] })
    deps.accountOf = async () => lead

    await expect(rotateGameLead('term_old', deps)).resolves.toEqual({
      rotated: true,
      lead: 'term_new',
      closed: 'term_old'
    })
    expect(events).toEqual(['launch on acct-lead', 'submit term_new', 'registered', 'answer'])
  })

  it('falls back to a default launch when the account is refused, and tells the person which one ran', async () => {
    const { deps, events } = host({ screens: [claudeScreen('')] })
    const launch = deps.launch
    deps.launch = async (accountId) => {
      if (accountId) {
        events.push(`refused ${accountId}`)
        throw new Error('That Claude account no longer exists.')
      }
      return launch()
    }
    deps.accountOf = async (handle) => (handle === 'term_old' ? lead : fallback)
    const note =
      'The fresh lead runs on default@example.com, not on lead@example.com like the outgoing lead: Orca could not open a tab on lead@example.com (That Claude account no longer exists.).'

    await expect(rotateGameLead('term_old', deps)).resolves.toMatchObject({
      rotated: true,
      accountNote: note
    })
    expect(events.slice(0, 4)).toEqual([
      'refused acct-lead',
      'launch',
      'submit term_new',
      'registered'
    ])
    expect(events).toContain(`owner: Orca started a fresh lead term_new. ${note}`)
  })

  it('keeps the note when text typed in the old pane keeps it open', async () => {
    const { deps } = host({ screens: [claudeScreen(''), claudeScreen('wait')] })
    deps.accountOf = async (handle) => (handle === 'term_old' ? lead : fallback)

    await expect(rotateGameLead('term_old', deps)).resolves.toEqual({
      rotated: false,
      reason: 'unsent',
      lead: 'term_new',
      accountNote:
        'The fresh lead runs on default@example.com, not on lead@example.com like the outgoing lead.'
    })
  })

  it("names no account when Orca cannot tell the outgoing lead's", async () => {
    const { deps, events } = host({ screens: [claudeScreen('')] })
    deps.accountOf = async (handle) => (handle === 'term_old' ? null : fallback)

    await expect(rotateGameLead('term_old', deps)).resolves.not.toHaveProperty('accountNote')
    expect(events[0]).toBe('launch')
  })
})

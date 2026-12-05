import { describe, expect, it } from 'vitest'
import { rotateGameLead, type GameLeadRotationDeps } from './orchestrator-game-lead-rotation'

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
}) {
  const events: string[] = []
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
    launch: async () => {
      events.push('launch')
      return 'term_new'
    },
    submit: async (handle) => {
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
    sleep: async () => {}
  }
  const answered: (() => Promise<void>)[] = []
  return { deps, events, answered }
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
      lead: 'term_new'
    })
    expect(events).toEqual(['launch', 'submit term_new', 'close term_new'])
  })

  it('closes the new tab at once when its prompt could not be submitted (ORCA-1580)', async () => {
    const { deps, events } = host({ screens: [claudeScreen('')], submitFails: true })

    await expect(rotateGameLead('term_old', deps)).resolves.toEqual({
      rotated: false,
      reason: 'not-registered',
      lead: 'term_new'
    })
    expect(events).toEqual(['launch', 'close term_new'])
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
    ).resolves.toEqual({ rotated: false, reason: 'not-registered', lead: 'term_new' })
    expect(sleeps).toBe(3)
    expect(events).toEqual(['launch', 'submit term_new', 'close term_new'])
  })
})

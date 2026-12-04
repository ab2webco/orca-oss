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
function host(opts: { screens: (string[] | Error)[]; registersAfter?: number }) {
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
    liveLead: async () => {
      if (!events.includes('launch') || ++reads <= (opts.registersAfter ?? 0)) {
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
    sleep: async () => {}
  }
  return { deps, events }
}

describe('orca game rotate-lead on the host (ORCA-1338)', () => {
  it('closes the old lead only after the new one registered', async () => {
    const { deps, events } = host({ screens: [claudeScreen('')], registersAfter: 3 })

    await expect(rotateGameLead('term_old', deps)).resolves.toEqual({
      rotated: true,
      lead: 'term_new',
      closed: 'term_old'
    })
    expect(events).toEqual(['launch', 'registered', 'close term_old'])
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
    expect(events).toEqual(['launch', 'registered'])
  })

  it('refuses when the old pane cannot be read', async () => {
    const { deps, events } = host({ screens: [new Error('pane gone')] })

    await expect(rotateGameLead('term_old', deps)).resolves.toMatchObject({
      rotated: false,
      reason: 'unreadable'
    })
    expect(events).toEqual([])
  })

  it('keeps the old lead when the new one never registers', async () => {
    const { deps, events } = host({ screens: [claudeScreen('')], registersAfter: 1_000 })

    await expect(rotateGameLead('term_old', deps)).resolves.toEqual({
      rotated: false,
      reason: 'not-registered',
      lead: 'term_new'
    })
    expect(events).toEqual(['launch'])
  })
})

import { describe, expect, it } from 'vitest'

import {
  deliveryTextOf,
  isLeadWatchCommand,
  LEAD_WATCH_PREAMBLE,
  watchLinesOf
} from '../hooks/lead-watch-lines'

describe('watchLinesOf', () => {
  it('keeps a line cut across two pieces whole, and only alert and report lines', () => {
    const first = watchLinesOf('', 'alert Merlin is idle\nreport worker_done ORCA-1')
    expect(first.lines).toEqual(['alert Merlin is idle'])
    const second = watchLinesOf(first.rest, '2 PR #12\nUsage: orca game watch\n')
    expect(second.lines).toEqual(['report worker_done ORCA-12 PR #12'])
    expect(second.rest).toBe('')
  })
})

describe('isLeadWatchCommand', () => {
  it('matches the lead watch however the CLI is spelled, and nothing else', () => {
    expect(isLeadWatchCommand('"$ORCA_GAME_CLI" game watch --lead')).toBe(true)
    expect(isLeadWatchCommand('orca-dev game watch --json --lead')).toBe(true)
    expect(isLeadWatchCommand('orca game watch')).toBe(false)
    expect(isLeadWatchCommand('orca game lead')).toBe(false)
    expect(isLeadWatchCommand(undefined)).toBe(false)
  })
})

describe('deliveryTextOf', () => {
  it('puts the failure first and keeps the lines the watch printed before it ended', () => {
    const text = deliveryTextOf(['alert Merlin is idle'], 'Orca: the mod could not run it.')
    expect(text.split('\n')[0]).toBe('Orca: the mod could not run it.')
    expect(text).toContain('alert Merlin is idle')
    expect(text).not.toContain('do not arm another watch')
  })
})

describe('the preamble (ORCA-1664)', () => {
  it('opens the first delivery and leaves the later ones as the lines alone', () => {
    const lines = [
      'alert ORCA-9 needs you: answer it',
      'report question ORCA-9 "Which host?" read: msg_3'
    ]
    expect(deliveryTextOf(lines, undefined)).toBe([LEAD_WATCH_PREAMBLE, '', ...lines].join('\n'))
    expect(deliveryTextOf(lines, undefined, false)).toBe(lines.join('\n'))
    expect(LEAD_WATCH_PREAMBLE).toContain('orchestration inbox --id <id>')
  })
})

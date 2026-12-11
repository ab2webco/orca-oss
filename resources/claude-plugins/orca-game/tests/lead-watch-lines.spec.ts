import { describe, expect, it } from 'vitest'

import { stringsOf } from '../hooks/game-strings'
import {
  deliveryTextOf,
  isLeadWatchCommand,
  isLeadWatchCountLine,
  LEAD_WATCH_HIDDEN_HEAD,
  LEAD_WATCH_PREAMBLE,
  leadWatchDeliveryOf,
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

describe('leadWatchDeliveryOf (ORCA-1696)', () => {
  const lines = [
    'report worker_done ORCA-12 PR #12@1a2b3c4d5e success "PR #12 ready" read: msg_1',
    'report question ORCA-9 "Which host?" read: msg_3',
    'alert Merlin (ORCA-9) is idle with no PR'
  ]

  it('shows the person one count line and keeps every line for the model', () => {
    const first = leadWatchDeliveryOf(lines, true, stringsOf('en').text.leadWatchNotices)
    expect(first.text).toBe('Orca team: 2 reports, 1 alert')
    expect(first.hidden).toBe([LEAD_WATCH_PREAMBLE, '', ...lines].join('\n'))
    const later = leadWatchDeliveryOf(lines.slice(2), false, stringsOf('en').text.leadWatchNotices)
    expect(later.text).toBe('Orca team: 1 alert')
    expect(later.hidden).toBe([LEAD_WATCH_HIDDEN_HEAD, lines[2]].join('\n'))
  })

  it("counts in the person's language", () => {
    const words = stringsOf('es').text.leadWatchNotices
    expect(leadWatchDeliveryOf(lines, false, words).text).toBe('Equipo Orca: 2 informes, 1 aviso')
    expect(leadWatchDeliveryOf(lines.slice(0, 1), false, words).text).toBe('Equipo Orca: 1 informe')
  })
})

describe('isLeadWatchCountLine (ORCA-1700)', () => {
  it('knows the count line in each language the mod speaks, built by the mod itself', () => {
    for (const locale of ['en', 'es'] as const) {
      const delivery = leadWatchDeliveryOf(
        ['report worker_done ORCA-1', 'alert ORCA-2 idle'],
        false,
        stringsOf(locale).text.leadWatchNotices
      )
      expect(isLeadWatchCountLine(delivery.text)).toBe(true)
    }
  })

  it('leaves every other prompt to the engine', () => {
    expect(isLeadWatchCountLine('Orca team: 2 reports\nalert ORCA-2 idle')).toBe(false)
    expect(isLeadWatchCountLine('Orca: the orca-game mod could not run your lead watch')).toBe(
      false
    )
    expect(isLeadWatchCountLine('fix the CI on #1849')).toBe(false)
  })
})

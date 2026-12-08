import { describe, expect, it } from 'vitest'

import { allyPartsOf } from '../hooks/allies'
import { cellWidthOf, fitCells } from '../hooks/cell-width'
import { hudGridOf } from '../hooks/fleet-hud'
import { sceneOf } from '../hooks/scenes/index'
import { glyphs } from './grid-digest'

const QUEST = sceneOf('quest')

describe('cell width', () => {
  it('counts wide East Asian characters as two cells', () => {
    expect(cellWidthOf('abc')).toBe(3)
    expect(cellWidthOf('チーム 3 人')).toBe(11)
    expect(cellWidthOf('팀원 3명')).toBe(8)
    expect(cellWidthOf('⚑ ● ○ ▤ ↻ ♥')).toBe(11)
  })

  it('cuts by cells and marks the cut with an ellipsis', () => {
    expect(fitCells('scout patrol', 20)).toBe('scout patrol')
    expect(fitCells('scout patrol', 6)).toBe('scout…')
    expect(fitCells('チームの状態', 7)).toBe('チーム…')
    expect(cellWidthOf(fitCells('チームの状態', 6))).toBeLessThanOrEqual(6)
    expect(fitCells('abc', 0)).toBe('')
  })
})

const PARTY = [
  { name: 'builder', phase: 'build', state: 'working', says: 'working' },
  { name: 'tester', phase: 'verify', state: 'working', mood: 'hurt', says: 'working' },
  { name: 'scribe', phase: 'docs', state: 'waiting', says: 'waiting' }
] as const

describe('hud member labels', () => {
  // Why: a tile has ten cells, so `Merlin · ORCA-13 …` would cut to `Merlin · …`.
  it('labels a member named after a scene character by the character alone', () => {
    const named = [
      { name: 'Merlin · ORCA-13 Write the docs', phase: 'docs', state: 'working', says: 'working' }
    ] as const
    expect(glyphs(hudGridOf(QUEST, named, 90, 4))).toContain('Merlin working')
  })
})

describe('hud at narrow widths', () => {
  it('never claims an empty party while teammates are there', () => {
    for (const columns of [30, 36, 40, 58]) {
      expect(glyphs(hudGridOf(QUEST, PARTY, columns, 4))).not.toContain('No party yet.')
    }
  })

  it('counts the teammates the frame has no room for', () => {
    expect(glyphs(hudGridOf(QUEST, PARTY, 58, 4))).toContain('+2')
    expect(glyphs(hudGridOf(QUEST, PARTY, 90, 4))).not.toContain('+')
  })
})

describe('ally rows', () => {
  const row = {
    key: 'ally-status-scout',
    tone: 'status',
    label: 'scout',
    text: '◆ 3 rangers on patrol along the northern ridge',
    badge: 'Opus 5.5·high'
  } as const
  const widthOf = (parts: ReturnType<typeof allyPartsOf>): number =>
    (parts.label === undefined ? 0 : cellWidthOf(parts.label) + 2) +
    cellWidthOf(parts.text) +
    1 +
    (parts.badge === undefined ? 0 : cellWidthOf(parts.badge) + 2)

  it('keeps everything when the row fits', () => {
    expect(allyPartsOf(row, 120)).toEqual({ label: 'scout', text: row.text, badge: row.badge })
  })

  it('cuts the text before the badge, and the badge once the text would drop below a word', () => {
    const mid = allyPartsOf(row, 50)
    expect(mid.badge).toBe(row.badge)
    expect(mid.text.endsWith('…')).toBe(true)
    expect(allyPartsOf(row, 30).badge).toBeUndefined()
    for (const columns of [20, 30, 40, 50, 60]) {
      expect(widthOf(allyPartsOf(row, columns))).toBeLessThanOrEqual(columns)
    }
  })
})

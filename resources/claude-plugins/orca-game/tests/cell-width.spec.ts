import { describe, expect, it } from 'vitest'

import { cellWidthOf, fitCells } from '../hooks/cell-width'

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

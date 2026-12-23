import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// ORCA-1692 review F2 (d2655cf): the phone read the Figures cues without the member stands the
// panel passed, so its lead still jumped. Both clients read through one call with every argument.
const root = join(__dirname, '..', '..', '..', '..', '..')
const panel = readFileSync(join(__dirname, 'TeamSceneDiorama.tsx'), 'utf8')
const phone = readFileSync(
  join(root, 'mobile', 'src', 'team-drawer', 'team-scene-diorama-engine.ts'),
  'utf8'
)
/** A call's arguments as written, spaces and the names of its own variables put aside. */
const argsOf = (source: string, name: string): string[] => {
  const at = source.indexOf(`${name}(`)
  expect(at, `${name} is called`).toBeGreaterThan(-1)
  let depth = 0
  let end = at + name.length
  do {
    const c = source[end]!
    depth += c === '(' || c === '{' || c === '[' ? 1 : c === ')' || c === '}' || c === ']' ? -1 : 0
    end += 1
  } while (depth > 0)
  return source
    .slice(at + name.length + 1, end - 1)
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean)
}

describe('the panel and the phone read the 3D scenes the same way', () => {
  it('read the Figures cues through the one shared call, with as many arguments', () => {
    for (const source of [panel, phone]) {
      expect(source).not.toMatch(/dioramaCuesAfter\(|dioramaAttendCueOf\(/)
    }
    expect(argsOf(phone, 'dioramaReadCues').length).toBe(7)
    expect(argsOf(panel, 'dioramaReadCues').length).toBe(7)
  })
})

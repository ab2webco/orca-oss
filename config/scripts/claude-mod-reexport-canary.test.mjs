import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canaryModFiles, runCanary } from './claude-mod-reexport-canary.mjs'

const REFUSAL =
  'relay.ts, compiled line 3 `export { stamp };`: stamp is exported as "stamp", which is not a function declared at the top of this file'

// A validator stub that answers by whether the mod routes the call through relay.ts.
function validator({ onReexport, onDirect }) {
  const seen = []
  const validate = (dir) => {
    const reexport = existsSync(join(dir, 'hooks/relay.ts'))
    seen.push({ reexport, register: readFileSync(join(dir, 'hooks/register.ts'), 'utf8') })
    return reexport ? onReexport : onDirect
  }
  return { validate, seen }
}

describe('claude mod re-export canary', () => {
  it('re-exports an imported function only in the mod that must fail', () => {
    const bad = canaryModFiles(true)
    expect(bad['hooks/relay.ts']).toContain('export { stamp }')
    expect(bad['hooks/register.ts']).toContain("from './relay'")
    const good = canaryModFiles(false)
    expect(good['hooks/relay.ts']).toBeUndefined()
    expect(good['hooks/register.ts']).toContain("from './source'")
  })

  it('passes when validate refuses the re-export and accepts the direct import', () => {
    const { validate, seen } = validator({
      onReexport: { status: 1, output: REFUSAL },
      onDirect: { status: 0, output: 'Validation passed' }
    })
    expect(runCanary({ validate })).toEqual([])
    expect(seen.map((s) => s.reexport)).toEqual([true, false])
  })

  it.each([
    ['validate accepts the re-export', { status: 0, output: 'Validation passed' }],
    ['validate fails for another reason', { status: 1, output: 'plugin.json: name missing' }]
  ])('fails when %s', (_, onReexport) => {
    const { validate } = validator({ onReexport, onDirect: { status: 0, output: '' } })
    expect(runCanary({ validate })).toEqual([
      expect.stringContaining('did not refuse the re-exported import')
    ])
  })

  it('fails when validate refuses the fixture without the re-export too', () => {
    const { validate } = validator({
      onReexport: { status: 1, output: REFUSAL },
      onDirect: { status: 1, output: 'types: cannot resolve claude-code' }
    })
    expect(runCanary({ validate })).toEqual([
      expect.stringContaining('refused the mod without the re-export')
    ])
  })
})

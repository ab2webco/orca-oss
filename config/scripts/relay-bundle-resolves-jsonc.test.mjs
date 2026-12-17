import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Why: jsonc-parser's UMD main requires its parts dynamically, so a bundle without the ESM
// mainFields crashes at startup on every host (SSH and WSL), and nothing else notices.
describe('build-relay.mjs', () => {
  const source = readFileSync(join(import.meta.dirname, 'build-relay.mjs'), 'utf8')
  it('sets mainFields on both relay bundles', () => {
    expect(source.match(/mainFields:\s*\['module', 'main'\]/g) ?? []).toHaveLength(2)
  })
})

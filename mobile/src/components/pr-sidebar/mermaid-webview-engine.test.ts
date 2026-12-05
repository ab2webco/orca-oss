import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MERMAID_ENGINE_JS } from './mermaid-webview-engine.generated'

type Version = [number, number, number]

function parseVersion(value: string): Version {
  const parts = value.split('.').map(Number)
  expect(parts).toHaveLength(3)
  return parts as Version
}

function compareVersions(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) {
      return a[i]! - b[i]!
    }
  }
  return 0
}

function dompurifyOverride(): string {
  const workspace = readFileSync(new URL('../../../pnpm-workspace.yaml', import.meta.url), 'utf8')
  const match = workspace.match(/^\s*dompurify@\^3:\s*(\d+\.\d+\.\d+)\s*$/m)
  expect(match, 'dompurify@^3 override in mobile/pnpm-workspace.yaml').not.toBeNull()
  return match![1]!
}

// DOMPurify stamps its version right before resetting `removed`; minified, that is
// `t.version="3.5.1",t.removed=[]` in every build of the library.
function embeddedDompurifyVersions(engineJs: string): string[] {
  const pattern = /([\w$]+)\.version\s*=\s*"(\d+\.\d+\.\d+)"\s*[,;]\s*\1\.removed\s*=\s*\[\]/g
  return Array.from(engineJs.matchAll(pattern), (match) => match[2]!)
}

// ORCA-1585: the WebView sanitizes diagrams with the DOMPurify embedded in the engine,
// not the node_modules copy, so the lockfile override only counts if it reaches here.
describe('mermaid WebView engine', () => {
  it('embeds a DOMPurify at or above the lockfile override', () => {
    const override = dompurifyOverride()
    const embedded = embeddedDompurifyVersions(MERMAID_ENGINE_JS)

    expect(embedded.length).toBeGreaterThan(0)
    for (const version of embedded) {
      expect(
        compareVersions(parseVersion(version), parseVersion(override)),
        `embedded DOMPurify ${version} is below the override ${override}`
      ).toBeGreaterThanOrEqual(0)
    }
  })
})

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(import.meta.dirname, '..', '..')
const buildScript = path.join(repoRoot, 'mobile', 'scripts', 'build-mermaid-webview-engine.mjs')
const generatedEngine = path.join(
  repoRoot,
  'mobile',
  'src',
  'components',
  'pr-sidebar',
  'mermaid-webview-engine.generated.ts'
)

// DOMPurify stamps its version right before resetting `removed`, minified or not.
function embeddedDompurifyVersions(engineSource) {
  const pattern =
    /([\w$]+)\.version\s*=\s*\\?"(\d+)\.(\d+)\.(\d+)\\?"\s*[,;]\s*\1\.removed\s*=\s*\[\]/g
  return Array.from(engineSource.matchAll(pattern), (m) => m.slice(2, 5).map(Number))
}

// ORCA-1585: mermaid's prebuilt mermaid.min.js carries DOMPurify 3.4.0, out of reach of
// the dompurify override; the phone's diagram engine must embed the resolved copy instead.
describe('mobile mermaid WebView engine build', () => {
  it('embeds a DOMPurify at or above 3.5.0', { timeout: 120_000 }, () => {
    execFileSync(process.execPath, [buildScript], { cwd: repoRoot, stdio: 'pipe' })
    const versions = embeddedDompurifyVersions(readFileSync(generatedEngine, 'utf8'))

    expect(versions.length).toBeGreaterThan(0)
    for (const [major, minor, patch] of versions) {
      expect(
        major * 1_000_000 + minor * 1000 + patch,
        `embedded DOMPurify ${major}.${minor}.${patch}`
      ).toBeGreaterThanOrEqual(3_005_000)
    }
  })
})

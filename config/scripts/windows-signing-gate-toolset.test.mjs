import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Why: the inner-binary signing gate silently degraded for four releases because it
// shelled out to a hardcoded `node_modules/7zip-bin/...` path that electron-builder
// 26.9+ no longer installs. Pin the signing workflow to the resolver instead (#6487).

const workflowsDir = resolve(import.meta.dirname, '../..', '.github', 'workflows')

const GATED_WORKFLOWS = ['windows-signing-rehearsal.yml']

function workflowSource(name) {
  return readFileSync(join(workflowsDir, name), 'utf8')
}

// Why a scanner and not a regex: PowerShell gates here contain braces inside
// strings (`"{0,-14} {1}  <{2}>" -f ...`) and inside comments, so naive brace
// counting mis-pairs and every scope assertion below silently degrades into
// "some text appears somewhere in the file". The same walk also lets assertions
// distinguish a keyword the shell executes from the same word sitting in a
// message string — downgrading `throw` to `Write-Host "...would throw..."`
// otherwise passes a `/\bthrow\b/` check while restoring the silent fail-open.

/** `source` split into `{start, end, kind}` spans, kind being 'code' | 'string' | 'comment'. */
function scanSpans(source) {
  // Here-strings use different terminator rules; refusing them beats mis-pairing silently.
  expect(source, 'here-strings are not understood by this scanner').not.toMatch(/@['"]/)
  const spans = []
  let i = 0
  while (i < source.length) {
    const char = source[i]
    if (char === '#') {
      const newline = source.indexOf('\n', i)
      const end = newline === -1 ? source.length : newline
      spans.push({ start: i, end, kind: 'comment' })
      i = end
      continue
    }
    if (char === "'") {
      let end = i + 1
      while (end < source.length) {
        if (source[end] !== "'") {
          end += 1
        } else if (source[end + 1] === "'") {
          end += 2 // doubled '' escapes a quote rather than closing the string
        } else {
          break
        }
      }
      end = Math.min(end + 1, source.length)
      spans.push({ start: i, end, kind: 'string' })
      i = end
      continue
    }
    if (char === '"') {
      let end = i + 1
      while (end < source.length && source[end] !== '"') {
        end += source[end] === '`' ? 2 : 1
      }
      end = Math.min(end + 1, source.length)
      spans.push({ start: i, end, kind: 'string' })
      i = end
      continue
    }
    let end = i
    while (end < source.length && !'#\'"'.includes(source[end])) {
      end += 1
    }
    spans.push({ start: i, end, kind: 'code' })
    i = end
  }
  return spans
}

/** `source` with the named span kinds blanked to spaces — same length, so indices still line up. */
function blank(source, spans, kinds) {
  const chars = source.split('')
  for (const span of spans) {
    if (!kinds.includes(span.kind)) {
      continue
    }
    for (let i = span.start; i < span.end; i += 1) {
      if (chars[i] !== '\n') {
        chars[i] = ' '
      }
    }
  }
  return chars.join('')
}

/** `source` with strings and comments blanked — for assertions about executed statements. */
function codeOf(source) {
  return blank(source, scanSpans(source), ['string', 'comment'])
}

/**
 * The `{ ... }` block opening after `marker`. `code` has strings and comments blanked, so a
 * keyword assertion against it can only be satisfied by a keyword the shell would execute;
 * `text` keeps strings but drops comments, for assertions about literals the gate emits.
 */
function blockAfter(source, marker, from = 0) {
  const spans = scanSpans(source)
  const code = blank(source, spans, ['string', 'comment'])
  const markerIndex = code.indexOf(marker, from)
  expect(markerIndex, `missing marker: ${marker}`).toBeGreaterThan(-1)
  const start = code.indexOf('{', markerIndex)
  expect(start, `no block opens after: ${marker}`).toBeGreaterThan(-1)
  let depth = 0
  let end = -1
  for (let i = start; i < source.length && end === -1; i += 1) {
    if (code[i] === '{') {
      depth += 1
    } else if (code[i] === '}') {
      depth -= 1
      if (depth === 0) {
        end = i
      }
    }
  }
  expect(end, `unbalanced block after: ${marker}`).toBeGreaterThan(-1)
  return {
    start,
    end,
    code: code.slice(start, end + 1),
    text: blank(source, spans, ['comment']).slice(start, end + 1)
  }
}

describe('Windows signing gates resolve 7za through the toolset resolver (#6487)', () => {
  for (const name of GATED_WORKFLOWS) {
    it(`${name} does not hardcode the removed 7zip-bin path`, () => {
      expect(workflowSource(name)).not.toContain('node_modules/7zip-bin')
    })

    it(`${name} resolves 7za via resolve-7za-path.mjs`, () => {
      expect(workflowSource(name)).toContain('node config/scripts/resolve-7za-path.mjs')
    })

    it(`${name} checks resolver failure before trimming its output`, () => {
      const source = workflowSource(name)
      const code = codeOf(source)
      const resolveIndex = code.indexOf('$7zaOutput = node config/scripts/resolve-7za-path.mjs')
      const exitCodeIndex = code.indexOf('$7zaExitCode = $LASTEXITCODE')
      const exitGuard = blockAfter(source, 'if ($7zaExitCode -ne 0)')
      const trimIndex = code.indexOf('$7za = ($7zaOutput | Out-String).Trim()')

      expect(resolveIndex).toBeGreaterThan(-1)
      expect(exitCodeIndex).toBeGreaterThan(resolveIndex)
      expect(exitGuard.start).toBeGreaterThan(exitCodeIndex)
      expect(exitGuard.code).toMatch(/\bthrow\b/)
      expect(trimIndex).toBeGreaterThan(exitGuard.end)
    })

    it(`${name} rejects an empty or non-file 7za path`, () => {
      const source = workflowSource(name)
      const guard = blockAfter(
        source,
        'if ([string]::IsNullOrWhiteSpace($7za) -or -not (Test-Path -LiteralPath $7za -PathType Leaf))'
      )
      expect(guard.code).toMatch(/\bthrow\b/)
    })
  }
})

import { describe, expect, it } from 'vitest'
import { extractTerminalFileLinkCandidates, extractTerminalFileLinks } from './terminal-links'

function readings(lineText: string) {
  return extractTerminalFileLinks(lineText).map(({ pathText, line, column }) => ({
    pathText,
    line,
    column
  }))
}

describe('terminal links read the line a tool prints after the path', () => {
  it.each([
    ["Build file '/home/u/app/build.gradle' line: 6", '/home/u/app/build.gradle', 6],
    ["Settings file 'C:\\src\\app\\settings.gradle' line: 2", 'C:\\src\\app\\settings.gradle', 2],
    ["Build file '/home/u/my app/build.gradle' line: 6", '/home/u/my app/build.gradle', 6],
    ['  File "/home/u/app/main.py", line 42, in <module>', '/home/u/app/main.py', 42]
  ])('reads the line after the quoted path in %j', (lineText, pathText, line) => {
    expect(readings(lineText)).toContainEqual({ pathText, line, column: null })
  })

  it.each([
    ['boom at a.pl line 3.', 'a.pl', 3],
    ['boom at /home/u/lib/Foo.pm line 42, <STDIN> line 1.', '/home/u/lib/Foo.pm', 42],
    ['PHP Warning:  Undefined variable $y in /home/u/a.php on line 12', '/home/u/a.php', 12],
    ['./deploy.sh: line 7: foo: command not found', './deploy.sh', 7],
    ['see src/a.ts lines 3', 'src/a.ts', null],
    ['see src/a.ts linear 3', 'src/a.ts', null],
    ['see src/a.ts line 3x', 'src/a.ts', null]
  ])('reads the line Perl, PHP and shells print after %j', (lineText, pathText, line) => {
    expect(readings(lineText)).toEqual([{ pathText, line, column: null }])
  })

  it('offers only the bare script path as a bash error candidate', () => {
    const candidates = extractTerminalFileLinkCandidates('./deploy.sh: line 7: foo: not found')
    expect(new Set(candidates.map((link) => `${link.pathText}:${link.line}`))).toEqual(
      new Set(['./deploy.sh:7'])
    )
  })

  it('keeps a :line:column the path already carries', () => {
    expect(readings('src/a.ts:12:3 line 9')).toEqual([
      { pathText: 'src/a.ts', line: 12, column: 3 }
    ])
  })

  it('does not read a compact JSON value as a line', () => {
    expect(readings('{"src/a.ts":95,"dist/b.js":4}')).not.toContainEqual(
      expect.objectContaining({ line: 95 })
    )
  })
})

describe('terminal links read a #L fragment after a plain path', () => {
  it.each([
    ['see src/foo.ts#L10C5 ok', 'src/foo.ts', 10, 5, 'src/foo.ts#L10C5'],
    ['see src/foo.ts#L10 for it', 'src/foo.ts', 10, null, 'src/foo.ts#L10'],
    ['see README.md#L10-L20 ok', 'README.md', 10, null, 'README.md#L10-L20'],
    ['see src/foo.ts:10#L0 ok', 'src/foo.ts', 10, null, 'src/foo.ts:10#L0'],
    ['see src/foo.ts#L10abc', 'src/foo.ts', null, null, 'src/foo.ts']
  ])('reads %j', (lineText, pathText, line, column, displayText) => {
    expect(extractTerminalFileLinks(lineText)).toMatchObject([
      { pathText, line, column, displayText }
    ])
  })
})

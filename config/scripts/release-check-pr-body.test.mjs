import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parsePrBody } from './release-check-pr-body.mjs'

const body = (sections) =>
  Object.entries(sections)
    .map(([title, text]) => `## ${title}\n\n${text}\n`)
    .join('\n')

describe('parsePrBody what to test', () => {
  it('reads the line under What to test, without the template comments', () => {
    const parsed = parsePrBody(
      body({
        'What to test':
          '<!-- One line the owner follows -->\nOpen a file with a terminal open.\n\nVerified live: yes'
      })
    )
    expect(parsed.whatToTest).toBe('Open a file with a terminal open.')
  })

  it('joins a what-to-test that wraps over several lines', () => {
    const parsed = parsePrBody(
      body({ 'What to test': 'Open the Team panel,\nthen hover a member.\nVerified live: yes' })
    )
    expect(parsed.whatToTest).toBe('Open the Team panel, then hover a member.')
  })

  it('leaves the Parity line out of what to test', () => {
    const parsed = parsePrBody(
      body({ 'What to test': 'Open the phone Team sheet.\nVerified live: yes\nParity: n/a' })
    )
    expect(parsed.whatToTest).toBe('Open the phone Team sheet.')
  })

  it('drops list markers, so the release notes never print "- - step"', () => {
    const parsed = parsePrBody(
      body({ 'What to test': '- Quit Orca Lab.\n* Run orca game fleet.\n2. Read the line.' })
    )
    expect(parsed.whatToTest).toBe('Quit Orca Lab. Run orca game fleet. Read the line.')
  })

  it('is null when the section is missing or holds only comments', () => {
    expect(parsePrBody(body({ Testing: 'ran tests' })).whatToTest).toBeNull()
    expect(
      parsePrBody(body({ 'What to test': '<!-- fill me -->\n\nVerified live:' })).whatToTest
    ).toBeNull()
    expect(parsePrBody(null).whatToTest).toBeNull()
  })

  it('strips nested and unclosed comments', () => {
    expect(parsePrBody(body({ 'What to test': '<!<!-- a -->-- b -->Real line' })).whatToTest).toBe(
      'Real line'
    )
    expect(parsePrBody(body({ 'What to test': 'Real line\n<!-- never closed' })).whatToTest).toBe(
      'Real line'
    )
  })

  it('keeps an N/A with its reason as written', () => {
    const parsed = parsePrBody(
      body({ 'What to test': 'N/A: CI-only change.\nVerified live: no - CI only' })
    )
    expect(parsed.whatToTest).toBe('N/A: CI-only change.')
  })
})

describe('parsePrBody verified live', () => {
  it('reads yes, and no with what was not run', () => {
    expect(parsePrBody(body({ 'What to test': 'x\nVerified live: yes' })).verifiedLive).toEqual({
      state: 'yes',
      note: null
    })
    expect(
      parsePrBody(body({ 'What to test': 'x\nVerified live: no - did not open the phone app' }))
        .verifiedLive
    ).toEqual({ state: 'no', note: 'did not open the phone app' })
  })

  it('falls back to the unchecked manual-test box of an older body', () => {
    const parsed = parsePrBody(
      body({
        Testing: '- [ ] I manually tested these changes locally\n- [x] Automated tests added'
      })
    )
    expect(parsed.verifiedLive).toEqual({ state: 'no', note: 'manual-test box unchecked' })
  })

  it('reads a checked manual-test box as yes and nothing at all as missing', () => {
    expect(
      parsePrBody(body({ Testing: '- [x] I manually tested these changes locally' })).verifiedLive
    ).toEqual({ state: 'yes', note: null })
    expect(parsePrBody(body({ Why: 'because' })).verifiedLive).toEqual({
      state: 'missing',
      note: null
    })
  })

  it('a blank Verified live line still falls back to the box', () => {
    const parsed = parsePrBody(
      body({
        'What to test': 'x\nVerified live:',
        Testing: '- [ ] I manually tested these changes locally'
      })
    )
    expect(parsed.verifiedLive.state).toBe('no')
  })
})

describe('parsePrBody captures', () => {
  it('lists images, videos and attachment links under Visual Proof', () => {
    const parsed = parsePrBody(
      body({
        'Visual Proof':
          '<!-- REQUIRED -->\n![before](https://github.com/user-attachments/assets/a1)\n<img src="https://example.test/b.png">\nhttps://github.com/user-attachments/assets/c3'
      })
    )
    expect(parsed.captures).toEqual({
      na: false,
      urls: [
        'https://github.com/user-attachments/assets/a1',
        'https://example.test/b.png',
        'https://github.com/user-attachments/assets/c3'
      ]
    })
  })

  it('marks N/A, and a missing section, as no captures', () => {
    expect(parsePrBody(body({ 'Visual Proof': 'N/A: no screenshot.' })).captures).toEqual({
      na: true,
      urls: []
    })
    expect(parsePrBody(body({ Why: 'x' })).captures).toEqual({ na: false, urls: [] })
  })

  it('counts a linked image or video, but not a link to the ticket or a doc', () => {
    const parsed = parsePrBody(
      body({
        'Visual Proof':
          'Ticket: https://tracker.test/browse/ORCA-1/ and [doc](https://example.test/guide)\n[after](https://example.test/after.png?raw=true) https://example.test/clip.mp4'
      })
    )
    expect(parsed.captures.urls).toEqual([
      'https://example.test/after.png?raw=true',
      'https://example.test/clip.mp4'
    ])
  })

  it('does not count URLs inside template comments', () => {
    const parsed = parsePrBody(
      body({ 'Visual Proof': '<!-- see https://example.test/doc -->\nN/A' })
    )
    expect(parsed.captures.urls).toEqual([])
  })
})

describe('the PR template', () => {
  it('has a What to test section whose template text reads as not filled in', () => {
    const template = readFileSync('.github/pull_request_template.md', 'utf8')
    expect(template).toMatch(/^## What to test$/m)
    const parsed = parsePrBody(template)
    expect(parsed.whatToTest).toBeNull()
    expect(parsed.verifiedLive.state).not.toBe('yes')
  })
})

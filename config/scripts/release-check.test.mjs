import { describe, expect, it } from 'vitest'
import { fetchPrs, parseArgs, repoFromRemote } from './release-check.mjs'

describe('repoFromRemote', () => {
  it('reads owner/name from ssh and https remotes', () => {
    expect(repoFromRemote('git@github.com:acme/app.git')).toBe('acme/app')
    expect(repoFromRemote('https://github.com/acme/app')).toBe('acme/app')
    expect(repoFromRemote('https://gitlab.com/acme/app.git')).toBeNull()
  })
})

describe('fetchPrs', () => {
  it('reads PR bodies and files in batches, one gh call per batch', () => {
    const calls = []
    const run = (args) => {
      calls.push(args)
      const query = args.find((one) => one.startsWith('query='))
      const numbers = [...query.matchAll(/pullRequest\(number: (\d+)\)/g)].map((m) => Number(m[1]))
      const repository = Object.fromEntries(
        numbers.map((number) => [
          `p${number}`,
          number === 3
            ? null
            : { body: `body ${number}`, files: { nodes: [{ path: `f${number}.ts` }] } }
        ])
      )
      return JSON.stringify({ data: { repository } })
    }
    const prs = fetchPrs({ repo: 'acme/app', numbers: [1, 2, 3, 2], run, batchSize: 2 })
    expect(calls).toHaveLength(2)
    expect(calls[0].slice(0, 2)).toEqual(['api', 'graphql'])
    expect(calls[0]).toContain('owner=acme')
    expect(calls[0]).toContain('name=app')
    expect([...prs.keys()]).toEqual([1, 2])
    expect(prs.get(2)).toEqual({ body: 'body 2', files: ['f2.ts'] })
  })

  it('keeps the batches that answered when one fails', () => {
    let call = 0
    const run = () => {
      call += 1
      if (call === 1) {
        throw new Error('rate limited')
      }
      return JSON.stringify({ data: { repository: { p2: { body: 'b', files: { nodes: [] } } } } })
    }
    const warnings = []
    const prs = fetchPrs({
      repo: 'acme/app',
      numbers: [1, 2],
      run,
      batchSize: 1,
      warn: (text) => warnings.push(text)
    })
    expect([...prs.keys()]).toEqual([2])
    expect(warnings[0]).toContain('rate limited')
  })
})

describe('parseArgs', () => {
  it('reads the range, format and section flags', () => {
    expect(
      parseArgs(['--from', 'v1', '--to', 'abc', '--json', '--section', 'what-to-test'])
    ).toEqual({
      from: 'v1',
      to: 'abc',
      json: true,
      section: 'what-to-test',
      repo: undefined,
      plane: false
    })
  })

  it('reads Plane for the full report unless --no-plane is given', () => {
    expect(parseArgs([]).plane).toBe(true)
    expect(parseArgs(['--json']).plane).toBe(true)
    expect(parseArgs(['--no-plane']).plane).toBe(false)
  })

  it('reads Plane for the escapes section and refuses it with --no-plane', () => {
    expect(parseArgs(['--section', 'escapes']).plane).toBe(true)
    expect(() => parseArgs(['--section', 'escapes', '--no-plane'])).toThrow(/--no-plane/)
  })

  it('refuses a section it does not know', () => {
    expect(() => parseArgs(['--section', 'nope'])).toThrow(/--section/)
  })
})

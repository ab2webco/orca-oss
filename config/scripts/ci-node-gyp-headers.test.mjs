import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'

const githubDir = resolve(import.meta.dirname, '../../.github')
const sharedAction = 'actions/use-external-node-gyp/action.yml'

describe('CI node-gyp setup', () => {
  it('installs node-gyp only through the shared action', () => {
    const inline = readdirSync(githubDir, { recursive: true })
      .filter((file) => /\.ya?ml$/.test(file) && file !== sharedAction)
      .flatMap((file) =>
        readFileSync(join(githubDir, file), 'utf8')
          .split('\n')
          .map((line, index) => ({ file, line: index + 1, text: line.trim() }))
          .filter(({ text }) => !text.startsWith('#') && /npm install -g node-gyp/.test(text))
      )
    expect(inline).toEqual([])
  })

  // Why: node-pty and cpu-features build in parallel and both downloaded the headers into one
  // cache dir; a half-written common.gypi failed the install with gyp "SyntaxError" (ORCA-1148).
  it('fetches the Node headers once before any native build runs', () => {
    const action = parse(readFileSync(join(githubDir, sharedAction), 'utf8'))
    const script = action.runs.steps.map((step) => step.run ?? step.with?.command ?? '').join('\n')
    expect(script).toMatch(/npm install -g node-gyp@\d+\.\d+\.\d+/)
    expect(script).toContain('npm_config_node_gyp=')
    expect(script).toMatch(/&& node "\$\(npm root -g\)\/node-gyp\/bin\/node-gyp\.js" install/)
  })

  // Why: nodejs.org served the headers body so slowly that all 3 attempts timed out and three
  // unit shards failed at setup (ORCA-1617); a cached copy skips the download.
  it('restores the Node headers from the cache before the fetch, which reuses them', () => {
    const steps = parse(readFileSync(join(githubDir, sharedAction), 'utf8')).runs.steps
    const fetchIndex = steps.findIndex((step) => /node-gyp\.js" install/.test(step.with?.command))
    const cacheIndex = steps.findIndex((step) => /^actions\/cache@v\d+$/.test(step.uses ?? ''))
    expect(cacheIndex).toBeGreaterThanOrEqual(0)
    expect(cacheIndex).toBeLessThan(fetchIndex)
    // Why: the save in the post step re-reads path, and there a nested composite's steps context
    // is empty; a path from a step output restored but never saved (run 47923626193).
    const pathEnv = steps[cacheIndex].with.path.match(/^\$\{\{ env\.(\w+) \}\}$/)?.[1]
    expect(pathEnv, 'the cache path comes from an env var, not a step output').toBeDefined()
    const locate = steps.slice(0, cacheIndex).find((step) => step.run?.includes(pathEnv))
    expect(locate?.run, "the env var is set by a step that locates node-gyp's cache dir").toMatch(
      /GITHUB_ENV/
    )
    expect(steps[cacheIndex].with.key).toContain('runner.os')
    expect(steps[cacheIndex].with.key).toContain('runner.arch')
    expect(steps[cacheIndex].with.key).toMatch(/steps\.[\w-]+\.outputs\.node-version/)
    // Why: without --ensure, node-gyp install downloads again even when the headers are there.
    expect(steps[fetchIndex].with.command).toMatch(/node-gyp\.js" install --ensure$/)
  })
})

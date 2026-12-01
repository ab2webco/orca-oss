#!/usr/bin/env node
/**
 * Proves the installed `claude plugin validate` still rejects a hooks module that re-exports an
 * imported function (`export { fn }`), the break #1302 met only in the merge queue (ORCA-1270).
 * It validates a throwaway mod twice: with the re-export it must fail on it, and with the same
 * function imported directly it must pass, so a broken fixture cannot pass for a strict validator.
 */

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const REEXPORT_REFUSAL = /stamp is exported as "stamp", which is not a function declared/

const SOURCE = `import type { EngineInterface } from 'claude-code'

export async function stamp($: EngineInterface) {
  return await $.clock.now()
}
`

function registerFrom(module) {
  return `import type { Register } from 'claude-code'

import { stamp } from './${module}'

export const register: Register = (on) => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await stamp($).catch(() => undefined)
    return started
  })
}
`
}

/** The mod's files by path; `reexport` routes the call through a module that re-exports it. */
export function canaryModFiles(reexport) {
  const files = {
    '.claude-plugin/plugin.json': `${JSON.stringify({
      name: 'reexport-canary',
      version: '0.0.0',
      description: 'Checks that plugin validate refuses a re-exported import.'
    })}\n`,
    'hooks/hooks.json': `${JSON.stringify({ modules: ['./register.ts'] })}\n`,
    'hooks/source.ts': SOURCE,
    'hooks/register.ts': registerFrom(reexport ? 'relay' : 'source')
  }
  if (reexport) {
    files['hooks/relay.ts'] = "import { stamp } from './source'\n\nexport { stamp }\n"
  }
  return files
}

function writeMod(root, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
}

function validateWithClaude(dir) {
  // Why the shell on Windows: npm installs claude there as a .cmd shim.
  const result = spawnSync('claude', ['plugin', 'validate', '.'], {
    cwd: dir,
    encoding: 'utf8',
    shell: process.platform === 'win32'
  })
  if (result.error) {
    throw result.error
  }
  return { status: result.status, output: `${result.stdout}${result.stderr}` }
}

/** Returns the problems found; empty when the validator refuses the re-export and only it. */
export function runCanary({ validate = validateWithClaude, root = tmpdir() } = {}) {
  const problems = []
  for (const reexport of [true, false]) {
    const dir = mkdtempSync(join(root, 'orca-mod-canary-'))
    try {
      writeMod(dir, canaryModFiles(reexport))
      const { status, output } = validate(dir)
      if (reexport && (status === 0 || !REEXPORT_REFUSAL.test(output))) {
        problems.push(`plugin validate did not refuse the re-exported import:\n${output}`)
      }
      if (!reexport && status !== 0) {
        problems.push(`plugin validate refused the mod without the re-export:\n${output}`)
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  return problems
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const problems = runCanary()
  for (const problem of problems) {
    console.error(`::error::${problem}`)
  }
  if (problems.length > 0) {
    process.exit(1)
  }
  console.log('plugin validate refuses a re-exported import and accepts the direct one.')
}

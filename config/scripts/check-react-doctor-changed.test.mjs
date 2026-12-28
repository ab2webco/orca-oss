import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { main } from './check-react-doctor-changed.mjs'
import { incompleteProjects } from './react-doctor-json-report.mjs'

const dirs = []
const savedArgv = process.argv
const savedEnv = { ...process.env }
afterEach(() => {
  process.argv = savedArgv
  process.env = { ...savedEnv }
  vi.restoreAllMocks()
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}

function writeFile(root, file, text) {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  writeFileSync(path.join(root, file), text)
}

// A base commit, then a commit that edits two React files.
function repoWithTwoChangedFiles() {
  const root = mkdtempSync(path.join(tmpdir(), 'react-doctor-gate-'))
  dirs.push(root)
  git(root, 'init', '-q')
  git(root, 'config', 'user.email', 'test@example.invalid')
  git(root, 'config', 'user.name', 'test')
  writeFile(root, 'package.json', '{"name":"fixture"}\n')
  writeFile(root, 'src/Palette.tsx', 'export const Palette = () => null\n')
  writeFile(root, 'src/Small.tsx', 'export const Small = () => null\n')
  git(root, 'add', '-A')
  git(root, 'commit', '-qm', 'base')
  const base = git(root, 'rev-parse', 'HEAD')
  writeFile(root, 'src/Palette.tsx', 'export const Palette = () => 1\n')
  writeFile(root, 'src/Small.tsx', 'export const Small = () => 1\n')
  git(root, 'add', '-A')
  git(root, 'commit', '-qm', 'change')
  return { root, base }
}

// Why a fake pnpm on PATH: the gate spawns `pnpm dlx react-doctor`, so the test drives the real
// call site and stays the same against a script that has no injection point.
function fakeReactDoctor({ report, exitCode }) {
  const bin = mkdtempSync(path.join(tmpdir(), 'fake-pnpm-'))
  dirs.push(bin)
  const record = path.join(bin, 'record.json')
  writeFileSync(path.join(bin, 'report.json'), JSON.stringify(report))
  writeFileSync(
    path.join(bin, 'pnpm'),
    `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.writeFileSync(${JSON.stringify(record)}, JSON.stringify({
  args,
  spawnTimeout: process.env.REACT_DOCTOR_OXLINT_SPAWN_TIMEOUT_MS ?? null
}))
const out = args.indexOf('--json-out')
if (out !== -1) fs.copyFileSync(${JSON.stringify(path.join(bin, 'report.json'))}, args[out + 1])
process.stdout.write('Scanned 2 files\\n')
process.exit(${exitCode})
`
  )
  chmodSync(path.join(bin, 'pnpm'), 0o755)
  process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`
  return () => JSON.parse(readFileSync(record, 'utf8'))
}

function project(root, fields) {
  return {
    directory: root,
    packageRoot: root,
    diagnostics: [],
    skippedChecks: [],
    analyzedFiles: [],
    analyzedFileCount: 0,
    scannedFileCount: 2,
    complete: true,
    elapsedMilliseconds: 1000,
    ...fields
  }
}

function runGate(root, base) {
  process.argv = [process.argv[0], 'check-react-doctor-changed.mjs', base]
  delete process.env.REACT_DOCTOR_OXLINT_SPAWN_TIMEOUT_MS
  delete process.env.GITHUB_EVENT_NAME
  const lines = []
  const capture = (...parts) => lines.push(parts.join(' '))
  vi.spyOn(console, 'log').mockImplementation(capture)
  vi.spyOn(console, 'error').mockImplementation(capture)
  const status = main(root, () => ({ proven: [] }))
  return { status, output: lines.join('\n') }
}

// Why POSIX only: on Windows the gate spawns pnpm.cmd, which Node runs only through a shell.
describe.skipIf(process.platform === 'win32')(
  'React Doctor gate on a scan that did not finish',
  () => {
    it('fails and names the file react-doctor dropped, although it exited 0', () => {
      const { root, base } = repoWithTwoChangedFiles()
      fakeReactDoctor({
        exitCode: 0,
        report: {
          ok: true,
          projects: [
            project(root, {
              complete: false,
              analyzedFiles: ['src/Small.tsx'],
              analyzedFileCount: 1,
              skippedCheckReasons: {
                'lint:partial':
                  '1 file(s) failed to lint and were skipped (src/Palette.tsx) — first failure: oxlint batch timed out: 60s budget exceeded'
              }
            })
          ]
        }
      })

      const { status, output } = runGate(root, base)

      expect(status).toBe(1)
      expect(output).toContain('ran out of time and left 1 of 2 file(s) unchecked in ./')
      expect(output).toMatch(/Not checked \(1\):\n\s+src\/Palette\.tsx$/m)
    })

    it('says it ran out of time and names every file when the lint phase hit its limit', () => {
      const { root, base } = repoWithTwoChangedFiles()
      fakeReactDoctor({
        exitCode: 1,
        report: {
          ok: true,
          projects: [
            project(root, {
              complete: false,
              skippedChecks: ['lint'],
              skippedCheckReasons: { lint: 'Lint analysis exceeded 300s and was skipped.' }
            })
          ]
        }
      })

      const { status, output } = runGate(root, base)

      expect(status).toBe(1)
      expect(output).toContain('Lint analysis exceeded 300s and was skipped.')
      expect(output).toContain('ran out of time and left 2 of 2 file(s) unchecked')
      expect(output).toMatch(/Not checked \(2\):\n\s+src\/Palette\.tsx\n\s+src\/Small\.tsx$/m)
    })

    it('prints a finding on a changed line and keeps react-doctor blocking verdict', () => {
      const { root, base } = repoWithTwoChangedFiles()
      fakeReactDoctor({
        exitCode: 1,
        report: {
          ok: true,
          projects: [
            project(root, {
              analyzedFiles: ['src/Palette.tsx', 'src/Small.tsx'],
              analyzedFileCount: 2,
              diagnostics: [
                {
                  normalizedFilePath: 'src/Palette.tsx',
                  line: 1,
                  column: 14,
                  plugin: 'react-doctor',
                  rule: 'no-derived-state-effect',
                  severity: 'error',
                  message: 'Derived state in an effect.'
                }
              ]
            })
          ]
        }
      })

      const { status, output } = runGate(root, base)

      expect(status).toBe(1)
      expect(output).toContain(
        'src/Palette.tsx:1:14 error react-doctor/no-derived-state-effect: Derived state in an effect.'
      )
      expect(output).toContain('React Doctor checked 2 of 2 file(s)')
      expect(output).not.toContain('Not checked')
    })

    it('gives the oxlint child 180 s, under the 300 s lint phase so a hung file still ends the scan', () => {
      const { root, base } = repoWithTwoChangedFiles()
      const recorded = fakeReactDoctor({
        exitCode: 0,
        report: {
          ok: true,
          projects: [
            project(root, {
              analyzedFiles: ['src/Palette.tsx', 'src/Small.tsx'],
              analyzedFileCount: 2
            })
          ]
        }
      })

      const { status } = runGate(root, base)

      expect(status).toBe(0)
      const spawnTimeout = Number(recorded().spawnTimeout)
      expect(spawnTimeout).toBe(180_000)
      expect(spawnTimeout).toBeLessThan(300_000)
    })
  }
)

describe('unchecked files per react-doctor project', () => {
  it('counts a nested project file against that project, not the root one', () => {
    const root = path.join(tmpdir(), 'repo')
    const report = {
      projects: [
        project(root, { analyzedFiles: ['src/A.tsx'], analyzedFileCount: 1, scannedFileCount: 1 }),
        project(path.join(root, 'mobile'), {
          complete: false,
          scannedFileCount: 1,
          skippedCheckReasons: { lint: 'Lint analysis exceeded 300s and was skipped.' }
        })
      ]
    }

    const [incomplete, ...rest] = incompleteProjects(root, report, [
      'mobile/app/B.tsx',
      'src/A.tsx'
    ])

    expect(rest).toEqual([])
    expect(incomplete).toMatchObject({
      directory: 'mobile/',
      outOfTime: true,
      unchecked: ['mobile/app/B.tsx']
    })
  })
})

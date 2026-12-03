import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parse } from 'yaml'

// ORCA-1339: the Lab Release notes take their "Qué probar" section from release-check.mjs.
const projectDir = resolve(import.meta.dirname, '../..')
const workflow = parse(readFileSync(join(projectDir, '.github/workflows/lab-release.yml'), 'utf8'))
const finalize = workflow.jobs.finalize
const notesStep = finalize.steps.find((step) => step.name === 'Set title, notes and Latest marker')

const EXPRESSIONS = {
  'needs.version.outputs.tag': '$RELEASE_TAG',
  'needs.version.outputs.title': 'Orca Lab test',
  'needs.version.outputs.version': '1.0.0-lab.2',
  'inputs.release_candidate': 'false'
}

function stepScript() {
  return notesStep.run.replace(/\$\{\{\s*([^}]+?)\s*\}\}/g, (_, expression) => {
    if (!(expression in EXPRESSIONS)) {
      throw new Error(`No test value for \${{ ${expression} }}`)
    }
    return EXPRESSIONS[expression]
  })
}

const FAKE_GH = `#!/usr/bin/env bash
if [[ "$1" == api ]]; then cat "$FAKE_PRS"; exit 0; fi
if [[ "$1 $2" == "release edit" ]]; then
  while [[ $# -gt 0 ]]; do
    if [[ "$1" == --notes-file ]]; then cp "$2" "$NOTES_COPY"; fi
    shift
  done
fi
`

const PR_BODY = [
  '## Summary',
  'The sky follows the zone.',
  '',
  '## What to test',
  '',
  'Set Agent Teams time zone to one where it is night and see the Team scene sky go dark.',
  '',
  'Verified live: yes'
].join('\n')

let workspace = null

// Why copies and not a symlink: node runs a symlinked entry under its real path, so main() would not run.
function copyReleaseCheck(repo) {
  const scripts = join(projectDir, 'config/scripts')
  mkdirSync(join(repo, 'config/scripts'), { recursive: true })
  for (const file of readdirSync(scripts)) {
    if (/^(release-check|merged-worktree)[\w-]*\.mjs$/.test(file) && !file.endsWith('.test.mjs')) {
      copyFileSync(join(scripts, file), join(repo, 'config/scripts', file))
    }
  }
}

afterEach(() => {
  if (workspace) {
    rmSync(workspace, { recursive: true, force: true })
    workspace = null
  }
})

function makeRepo(tags) {
  // Why realpath: release-check.mjs runs main() only when its argv path is its real path (macOS /var).
  workspace = realpathSync(mkdtempSync(join(tmpdir(), 'lab-release-wtt-')))
  const repo = join(workspace, 'repo')
  const git = (args, date) =>
    execFileSync('git', ['-C', repo, ...args], {
      stdio: 'pipe',
      env: { ...process.env, GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date }
    })
  execFileSync('git', ['init', '-q', repo])
  git(['config', 'user.email', 'test@example.com'])
  git(['config', 'user.name', 'test'])
  const commits = [
    ['chore: base', '2026-01-01T00:00:00Z'],
    ['feat(scene): the sky follows the zone (ORCA-7) (#5)', '2026-01-02T00:00:00Z']
  ]
  commits.forEach(([subject, date], index) => {
    git(['commit', '-q', '--allow-empty', '-m', subject], date)
    if (tags[index]) {
      git(['tag', tags[index]], date)
    }
  })
  copyReleaseCheck(repo)
  const bin = join(workspace, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'gh'), FAKE_GH)
  chmodSync(join(bin, 'gh'), 0o755)
  const prs = { data: { repository: { p5: { body: PR_BODY, files: { nodes: [] } } } } }
  writeFileSync(join(workspace, 'prs.json'), JSON.stringify(prs))
  return { repo, bin }
}

function runNotesStep({ repo, bin }, tag) {
  const notes = join(workspace, 'notes.md')
  const result = execFileSync('bash', ['-e', '-c', stepScript()], {
    cwd: repo,
    encoding: 'utf8',
    stdio: 'pipe',
    env: {
      ...process.env,
      PATH: [bin, dirname(process.execPath), process.env.PATH].join(delimiter),
      ORCA_CLI_COMMAND: '',
      RELEASE_TAG: tag,
      GITHUB_REPOSITORY: 'acme/app',
      GH_TOKEN: 'test',
      VERIFIED_SHA: 'abc123',
      GATE_REASON: 'gate-passed',
      GATE_HEADLINE: 'green',
      FAKE_PRS: join(workspace, 'prs.json'),
      NOTES_COPY: notes
    }
  })
  return { stdout: result, notes: existsSync(notes) ? readFileSync(notes, 'utf8') : null }
}

describe.skipIf(process.platform === 'win32')('Lab Release notes: Qué probar', () => {
  it('lists each merged PR’s what-to-test line, before the changelog', () => {
    const { notes } = runNotesStep(makeRepo(['v1.0.0-lab.1', 'v1.0.0-lab.2']), 'v1.0.0-lab.2')
    const section = notes.indexOf('## Qué probar')
    expect(section).toBeGreaterThan(-1)
    expect(notes).toContain(
      '- Set Agent Teams time zone to one where it is night and see the Team scene sky go dark. (ORCA-7)'
    )
    expect(section).toBeLessThan(notes.indexOf('## Novedades'))
  })

  it('still publishes the notes, saying so, when the list cannot be built', () => {
    const { stdout, notes } = runNotesStep(makeRepo([null, 'v1.0.0-lab.2']), 'v1.0.0-lab.2')
    expect(stdout).toContain('::warning::release-check could not build the what-to-test list')
    expect(notes).toContain('No se pudo armar la lista de qué probar')
    expect(notes).toContain('## Validación')
  })

  it('reads PR bodies with a token that may read pull requests', () => {
    expect(notesStep.env.GH_TOKEN).toBe('${{ secrets.GITHUB_TOKEN }}')
    expect(finalize.permissions).toMatchObject({ contents: 'write', 'pull-requests': 'read' })
  })
})

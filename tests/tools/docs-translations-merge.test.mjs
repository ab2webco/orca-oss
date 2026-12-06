import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { stampTranslation, translationStatus } from '../../site/scripts/docs-translations.mjs'

// The conflict ORCA-1057 fixes: PRs that edit different parts of one English doc and restamp.
describe('translation stamps under parallel edits', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'site-translations-git-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args],
      { cwd: dir, stdio: 'pipe' }
    ).toString()
  const en = path.join(dir, 'docs/user/install.md')
  const es = path.join(dir, 'docs/user/es/install.md')
  const edit = (file, from, to) => writeFileSync(file, readFileSync(file, 'utf8').replace(from, to))
  const status = () => translationStatus('docs/user/install.md', 'es', dir).state
  const checkout = (branch) => {
    git('reset', '-q', '--hard')
    git('checkout', '-q', '--detach', branch)
  }

  mkdirSync(path.dirname(es), { recursive: true })
  writeFileSync(en, '# Install\n\nGet it.\n\n## First run\n\nOpen it.\n\n## Update\n\nUpdate it.\n')
  writeFileSync(
    es,
    '# Instalar\n\nConsíguelo.\n\n## Primer uso\n\nÁbrelo.\n\n## Actualizar\n\nActualízalo.\n'
  )
  stampTranslation(es, dir)
  git('init', '-q')
  git('add', '.')
  git('commit', '-qm', 'base')
  const base = git('rev-parse', 'HEAD').trim()
  git('checkout', '-qb', 'intro')
  edit(en, 'Get it.', 'Download it.')
  edit(es, 'Consíguelo.', 'Descárgalo.')
  stampTranslation(es, dir)
  git('commit', '-qam', 'intro')
  git('checkout', '-qb', 'update', base)
  edit(en, 'Update it.', 'Update it from Settings.')
  edit(es, 'Actualízalo.', 'Actualízalo desde Ajustes.')
  stampTranslation(es, dir)
  git('commit', '-qam', 'update')
  git('checkout', '-qb', 'untranslated', base)
  edit(en, 'Update it.', 'Update it from Settings.')
  git('commit', '-qam', 'untranslated')

  for (const [first, second] of [
    ['intro', 'update'],
    ['update', 'intro']
  ]) {
    it(`merges ${first} then ${second} with no conflict and a current translation`, () => {
      checkout(first)
      git('merge', '-q', '--no-edit', second)
      expect(status()).toBe('current')
    })
  }

  it('still reports the translation stale when one branch skipped it', () => {
    checkout('intro')
    git('merge', '-q', '--no-edit', 'untranslated')
    expect(status()).toBe('stale')
  })
})

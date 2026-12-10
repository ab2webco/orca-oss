import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { expect, test } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { getActiveWorktreeContext } from './helpers/markdown-ordered-list-exit'

// A clean tab whose file is rewritten from CRLF to LF must save the next edit with LF.
test('a clean tab saves with the line ending of the file it reloaded', async ({ orcaPage }) => {
  test.setTimeout(120_000)
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  const { worktreeId, rootPath } = await getActiveWorktreeContext(orcaPage)
  const directory = path.join(rootPath, `orca-e2e-eol-${randomUUID()}`)
  const filePath = path.join(directory, 'notes.txt')
  await mkdir(directory, { recursive: true })
  await writeFile(filePath, 'one\r\ntwo\r\n', 'utf8')

  const modelText = () =>
    orcaPage.evaluate((expectedPath) => {
      const probe = window.__monacoEditorE2E
      return probe?.filePath === expectedPath ? probe.snapshot().valueTail : null
    }, filePath)

  try {
    await orcaPage.evaluate(
      ({ filePath, relativePath, worktreeId }) => {
        window.__store?.getState().openFile({
          filePath,
          relativePath,
          worktreeId,
          language: 'plaintext',
          mode: 'edit'
        })
      },
      { filePath, relativePath: path.relative(rootPath, filePath), worktreeId }
    )
    await expect.poll(modelText, { timeout: 20_000 }).toBe('two')

    // A dos2unix-style rewrite outside Orca, with one changed line.
    await writeFile(filePath, 'one\nTWO\n', 'utf8')
    await expect
      .poll(modelText, { timeout: 20_000, message: 'the clean tab did not reload the file' })
      .toBe('TWO')

    await orcaPage.locator('.monaco-editor .view-lines').first().click()
    await orcaPage.keyboard.press('ControlOrMeta+End')
    await orcaPage.keyboard.type('x')
    await orcaPage.keyboard.press('ControlOrMeta+S')

    await expect.poll(() => readFileSync(filePath, 'utf8'), { timeout: 10_000 }).toContain('x')
    expect(readFileSync(filePath, 'utf8')).toBe('one\nTWO\nx')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

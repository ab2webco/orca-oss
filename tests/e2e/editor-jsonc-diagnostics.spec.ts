import { randomUUID } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Page } from '@stablyai/playwright-test'
import { expect, test } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { getActiveWorktreeContext } from './helpers/markdown-ordered-list-exit'

// A comment and a trailing comma: JSONC allows the comment and warns on the comma; strict JSON errors on both.
const JSONC_TEXT = '{\n  // build settings\n  "strict": true,\n}\n'
const ERROR = 8
const WARNING = 4

async function openJsonFile(page: Page, worktreeId: string, rootPath: string, filePath: string) {
  await page.evaluate(
    ({ filePath, relativePath, worktreeId }) => {
      window.__store?.getState().openFile({
        filePath,
        relativePath,
        worktreeId,
        language: 'json',
        mode: 'edit'
      })
    },
    { filePath, relativePath: path.relative(rootPath, filePath), worktreeId }
  )
}

async function markersOf(page: Page, filePath: string) {
  return page.evaluate((expectedPath) => {
    const probe = window.__monacoEditorE2E
    if (probe?.filePath !== expectedPath) {
      return null
    }
    const markers = probe.markers()
    // Why: the JSON worker validates after the model mounts; no markers yet means not validated yet.
    return markers.length > 0 ? markers.map(({ line, severity }) => `${line}:${severity}`) : null
  }, filePath)
}

test('tsconfig.json comments are not errors while a plain .json keeps strict errors', async ({
  orcaPage
}) => {
  test.setTimeout(120_000)
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  const { worktreeId, rootPath } = await getActiveWorktreeContext(orcaPage)
  const directory = path.join(rootPath, `.orca-e2e-jsonc-${randomUUID()}`)
  const tsconfigPath = path.join(directory, 'tsconfig.json')
  const strictPath = path.join(directory, 'settings.json')
  await mkdir(directory, { recursive: true })
  await writeFile(tsconfigPath, JSONC_TEXT, 'utf8')
  await writeFile(strictPath, JSONC_TEXT, 'utf8')

  try {
    await openJsonFile(orcaPage, worktreeId, rootPath, strictPath)
    await expect
      .poll(() => markersOf(orcaPage, strictPath), {
        timeout: 30_000,
        message: 'the strict .json control got no JSON diagnostics'
      })
      .toEqual(expect.arrayContaining([`2:${ERROR}`, `3:${ERROR}`]))

    await openJsonFile(orcaPage, worktreeId, rootPath, tsconfigPath)
    await expect
      .poll(() => markersOf(orcaPage, tsconfigPath), {
        timeout: 30_000,
        message: 'tsconfig.json did not get JSONC diagnostics'
      })
      .toEqual([`3:${WARNING}`])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

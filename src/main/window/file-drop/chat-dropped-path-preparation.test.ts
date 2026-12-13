import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createDragTempCopyLane,
  createDroppedPathPreparationQueue,
  prepareDroppedPaths
} from './chat-dropped-path-preparation'

let root: string
let env: { platform: NodeJS.Platform; sourceTempRoot: string; copyRoot: string }
let shot: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'orca-drop-'))
  env = {
    platform: 'darwin',
    sourceTempRoot: path.join(root, 'T'),
    copyRoot: path.join(root, 'copies')
  }
  const provider = path.join(env.sourceTempRoot, 'TemporaryItems', 'NSIRD_screencaptureui_1')
  await mkdir(provider, { recursive: true })
  shot = path.join(provider, 'Screenshot.png')
  await writeFile(shot, 'png bytes')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('chat dropped-path preparation', () => {
  it('hands ordinary dropped files back as they are, without copying', () => {
    const prepare = createDroppedPathPreparationQueue(
      {
        platform: 'darwin',
        getCopyEnvironment: () => Promise.reject(new Error('must not copy')),
        watchRenderer: () => ({ signal: new AbortController().signal, dispose: () => {} })
      },
      createDragTempCopyLane()
    )

    expect(prepare({ consumer: 'local-chat', paths: ['/Users/me/a.png', '/tmp/b.txt'] })).toEqual({
      paths: ['/Users/me/a.png', '/tmp/b.txt'],
      failures: []
    })
  })

  it('copies a screenshot a drag provider will delete, so a local chat can still send it', async () => {
    const prepared = await prepareDroppedPaths({ consumer: 'local-chat', paths: [shot] }, env)

    expect(prepared.failures).toEqual([])
    expect(prepared.paths).toHaveLength(1)
    expect(prepared.paths[0].startsWith(env.copyRoot)).toBe(true)
    expect(path.basename(prepared.paths[0])).toBe('Screenshot.png')
    expect(await readFile(prepared.paths[0], 'utf8')).toBe('png bytes')
  })

  it('reports a provider file that is gone instead of handing over a dead path', async () => {
    await rm(shot)

    const prepared = await prepareDroppedPaths({ consumer: 'agent', paths: [shot] }, env)

    expect(prepared.paths).toEqual([])
    expect(prepared.failures).toEqual([
      expect.objectContaining({ target: 'rejected', reason: 'temp-copy-failed', pathCount: 1 })
    ])
  })
})

import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./filesystem-auth', () => ({ authorizeExternalPath: vi.fn() }))

const { stageOneSourceForRuntimeUpload } = await import('./filesystem-runtime-upload-staging')

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

describe.skipIf(process.platform === 'win32')('stageOneSourceForRuntimeUpload', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orca-upload-staging-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('records the identity an upload later checks the file against', async () => {
    const file = join(dir, 'notes.txt')
    writeFileSync(file, 'hello')
    const stat = statSync(file)

    const staged = await stageOneSourceForRuntimeUpload(file)

    expect(staged).toMatchObject({
      status: 'staged',
      entries: [
        {
          relativePath: '',
          kind: 'file',
          contentBase64: Buffer.from('hello').toString('base64'),
          byteLength: 5,
          inode: stat.ino,
          deviceId: stat.dev,
          modifiedAtMs: stat.mtimeMs
        }
      ]
    })
  })

  it('names an extensionless image by its bytes only when asked', async () => {
    const photo = join(dir, 'telegram-photo')
    writeFileSync(photo, PNG)
    const text = join(dir, 'README')
    writeFileSync(text, 'plain text')
    const named = join(dir, 'shot.jpeg')
    writeFileSync(named, PNG)

    const ask = { nameExtensionlessImages: true }
    expect(await stageOneSourceForRuntimeUpload(photo, ask)).toMatchObject({
      name: 'telegram-photo.png'
    })
    expect(await stageOneSourceForRuntimeUpload(photo)).toMatchObject({ name: 'telegram-photo' })
    expect(await stageOneSourceForRuntimeUpload(text, ask)).toMatchObject({ name: 'README' })
    expect(await stageOneSourceForRuntimeUpload(named, ask)).toMatchObject({ name: 'shot.jpeg' })
  })
})

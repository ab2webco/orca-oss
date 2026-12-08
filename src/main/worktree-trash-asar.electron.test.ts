import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { build as buildVite } from 'vite'

const electronBinary = createRequire(import.meta.url)('electron') as string
const fixtureRoots: string[] = []

afterAll(() => {
  for (const root of fixtureRoots) {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})

/** A valid one-file asar archive: Electron's fs only treats a file as a directory when its header parses. */
function writeAsarArchive(archivePath: string): void {
  const content = Buffer.from('asar payload')
  const headerJson = Buffer.from(
    JSON.stringify({ files: { 'index.js': { size: content.length, offset: '0' } } })
  )
  const padding = (4 - (headerJson.length % 4)) % 4
  const headerPickle = Buffer.alloc(8 + headerJson.length + padding)
  headerPickle.writeUInt32LE(4 + headerJson.length + padding, 0)
  headerPickle.writeUInt32LE(headerJson.length, 4)
  headerJson.copy(headerPickle, 8)
  const sizePickle = Buffer.alloc(8)
  sizePickle.writeUInt32LE(4, 0)
  sizePickle.writeUInt32LE(headerPickle.length, 4)
  writeFileSync(archivePath, Buffer.concat([sizePickle, headerPickle, content]))
}

describe('worktree trash sweep under Electron', () => {
  // Why (ORCA-741): every trashed worktree carries electron/dist's default_app.asar, and Electron's
  // patched fs failed the sweep with ENOTEMPTY on its parent, so the trash never shrank.
  it('removes a trash entry whose node_modules holds an .asar archive', async () => {
    const root = mkdtempSync(join(tmpdir(), 'orca-worktree-trash-asar-'))
    fixtureRoots.push(root)
    const workspaceRoot = join(root, 'workspaces')
    const trashEntry = join(workspaceRoot, '.orca-worktree-trash', 'wt-1793376792797-26ca9b5e')
    const resources = join(trashEntry, 'node_modules', 'electron', 'dist', 'Resources')
    mkdirSync(resources, { recursive: true })
    writeAsarArchive(join(resources, 'default_app.asar'))
    writeFileSync(join(trashEntry, 'package.json'), '{}')

    const bundlePath = join(root, 'worktree-trash.cjs')
    await buildVite({
      configFile: false,
      logLevel: 'silent',
      build: {
        emptyOutDir: false,
        lib: {
          entry: join(process.cwd(), 'src/main/worktree-trash.ts'),
          formats: ['cjs'],
          fileName: () => 'worktree-trash.cjs'
        },
        outDir: root,
        target: 'node20',
        rollupOptions: { external: ['electron', /^node:/] }
      }
    })
    const script = `
const { sweepStaleWorktreeTrash } = require(${JSON.stringify(bundlePath)})
const originalWarn = console.warn
console.warn = (...args) => { originalWarn(...args); process.exitCode = 3 }
sweepStaleWorktreeTrash([${JSON.stringify(workspaceRoot)}]).then((result) => {
  process.stdout.write('\\nRESULT ' + JSON.stringify(result))
})
`
    const run = spawnSync(electronBinary, ['-e', script], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      encoding: 'utf8',
      timeout: 60_000
    })

    expect(run.error).toBeUndefined()
    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0)
    expect(JSON.parse(run.stdout.split('\nRESULT ')[1] ?? 'null')).toEqual({ removed: 1 })
    expect(existsSync(trashEntry)).toBe(false)
  }, 90_000)
})

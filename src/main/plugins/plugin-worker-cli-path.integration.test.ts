import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { build } from 'esbuild'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { resolveOrcaCliAbsolutePath } from '../cli/orca-cli-absolute-path'
import { startPluginWorker, type PluginWorkerHandle } from './plugin-host-process'

// What a plugin worker does to reach Orca: the absolute path Orca hands it, else bare `orca`.
const PLUGIN_SOURCE = `
import { spawnSync } from 'node:child_process'
export default function activate(orca) {
  orca.commands.register('run', async () => {
    const result = spawnSync(process.env.ORCA_CLI_PATH ?? 'orca', ['--version'], {
      encoding: 'utf8',
      timeout: 3000
    })
    return { stdout: result.stdout, timedOut: result.error?.code === 'ETIMEDOUT' }
  })
}
`

// Mimics GNOME Orca's /usr/bin/orca: rejects the arguments and keeps running.
const SCREEN_READER = '#!/bin/sh\necho "orca: error: unrecognized arguments" >&2\nexec sleep 30\n'
const ORCA_CLI = '#!/bin/sh\necho "orca-cli $*"\n'

let root = ''
let hostEntryPath = ''
let worker: PluginWorkerHandle | null = null

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'orca-plugin-cli-path-'))
  hostEntryPath = join(root, 'host', 'plugin-host-entry.cjs')
  await build({
    entryPoints: {
      'plugin-host-entry': join(process.cwd(), 'src', 'main', 'plugins', 'plugin-host-entry.ts'),
      'plugin-host-preload': join(process.cwd(), 'src', 'main', 'plugins', 'plugin-host-preload.ts')
    },
    outdir: join(root, 'host'),
    outExtension: { '.js': '.cjs' },
    bundle: true,
    platform: 'node',
    target: 'node18',
    format: 'cjs',
    logLevel: 'silent'
  })
}, 30_000)

afterEach(async () => {
  await worker?.dispose()
  worker = null
  vi.unstubAllEnvs()
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

async function writeExecutable(path: string, body: string): Promise<void> {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, body)
  await chmod(path, 0o755)
}

describe.skipIf(process.platform === 'win32')(
  'a plugin worker on a Linux host with GNOME Orca',
  () => {
    it('reaches the Orca CLI, not the screen reader that owns bare orca (ORCA-1006)', async () => {
      const screenReaderBin = join(root, 'usr', 'bin')
      await writeExecutable(join(screenReaderBin, 'orca'), SCREEN_READER)
      vi.stubEnv('PATH', `${screenReaderBin}${delimiter}${process.env.PATH ?? ''}`)
      const resourcesPath = join(root, 'opt', 'orca-ide', 'resources')
      await writeExecutable(join(resourcesPath, 'bin', 'orca-ide'), ORCA_CLI)
      const pluginRoot = join(root, 'plugin')
      await mkdir(pluginRoot, { recursive: true })
      await writeFile(join(pluginRoot, 'main.mjs'), PLUGIN_SOURCE)

      worker = await startPluginWorker({
        pluginId: 'orca-samples.cli-path',
        rootDir: pluginRoot,
        mainEntry: 'main.mjs',
        entryPath: hostEntryPath,
        grantedCapabilities: ['process:spawn'],
        executeHostCall: async () => ({ ok: true, value: null }),
        log: vi.fn(),
        cliPath: resolveOrcaCliAbsolutePath({
          isPackaged: true,
          userDataPath: join(root, 'user-data'),
          resourcesPath,
          platform: 'linux'
        })
      })

      await expect(worker.invokeCommand('run')).resolves.toEqual({
        stdout: 'orca-cli --version\n',
        timedOut: false
      })
    })
  }
)

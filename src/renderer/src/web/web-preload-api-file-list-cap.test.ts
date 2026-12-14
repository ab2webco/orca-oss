import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeRpcResponse } from '../../../shared/runtime-rpc-envelope'
import {
  installBrowserGlobals,
  writeStoredRuntimeEnvironment
} from './web-preload-api-test-harness'

const WORKTREES = [
  { id: 'repo-1::/srv/repo', repoId: 'repo-1', path: '/srv/repo', hostId: 'local' }
]

describe('web client file listing cap', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.doMock('./web-runtime-client', () => ({
      WebRuntimeClient: class {
        call(method: string): Promise<RuntimeRpcResponse<unknown>> {
          const result =
            method === 'files.listAll'
              ? { files: ['a.ts', 'b.ts', 'c.ts'].map((relativePath) => ({ relativePath })) }
              : { worktrees: WORKTREES, repos: [{ id: 'repo-1', path: '/srv/repo' }] }
          return Promise.resolve({ id: method, ok: true, result, _meta: { runtimeId: 'rt-1' } })
        }

        close(): void {}
      }
    }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.doUnmock('./web-runtime-client')
  })

  it("returns no more paths than the caller's cap, and all of them without one", async () => {
    const globals = installBrowserGlobals('Linux')
    writeStoredRuntimeEnvironment(globals.storage, 'web-server-a')
    const { installWebPreloadApi } = await import('./web-preload-api')
    installWebPreloadApi()

    await expect(
      globals.window.api.fs.listFiles({ rootPath: '/srv/repo', maxResults: 2 })
    ).resolves.toEqual(['a.ts', 'b.ts'])
    await expect(globals.window.api.fs.listFiles({ rootPath: '/srv/repo' })).resolves.toEqual([
      'a.ts',
      'b.ts',
      'c.ts'
    ])
  })
})

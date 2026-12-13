import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeRpcResponse } from '../../../shared/runtime-rpc-envelope'
import {
  installBrowserGlobals,
  writeStoredRuntimeEnvironment
} from './web-preload-api-test-harness'

// A whole 2x3 RGBA PNG.
const NOTES_PNG = Uint8Array.from([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 2, 0, 0, 0, 3, 8, 6, 0, 0,
  0, 185, 234, 222, 129, 0, 0, 0, 27, 73, 68, 65, 84, 120, 156, 99, 96, 208, 8, 168, 88, 112, 226,
  131, 4, 3, 132, 114, 200, 96, 128, 80, 19, 118, 0, 0, 146, 219, 11, 161, 109, 59, 12, 242, 0, 0,
  0, 0, 73, 69, 78, 68, 174, 66, 96, 130
])

function recordRuntimeCalls(): { method: string; params: unknown }[] {
  const runtimeCalls: { method: string; params: unknown }[] = []
  vi.doMock('./web-runtime-client', () => ({
    WebRuntimeClient: class {
      call(method: string, params?: unknown): Promise<RuntimeRpcResponse<unknown>> {
        runtimeCalls.push({ method, params })
        const result = method === 'clipboard.startImageUpload' ? { uploadId: 'upload-1' } : '/p.png'
        return Promise.resolve({
          id: `call-${runtimeCalls.length}`,
          ok: true,
          result,
          _meta: { runtimeId: 'runtime-1' }
        })
      }

      close(): void {}
    }
  }))
  return runtimeCalls
}

// FileReader reports the bytes it read, so a test can tell which picture was sent.
function installByteReportingFileReader(clipboardRead: () => Promise<unknown>): void {
  vi.stubGlobal(
    'FileReader',
    class {
      result: string | null = null
      error: DOMException | null = null
      onload: (() => void) | null = null
      onerror: (() => void) | null = null

      readAsDataURL(blob: Blob): void {
        void blob.arrayBuffer().then((bytes) => {
          this.result = `data:${blob.type};base64,${Buffer.from(bytes).toString('base64')}`
          this.onload?.()
        })
      }
    }
  )
  vi.stubGlobal('navigator', {
    userAgent: 'Linux',
    hardwareConcurrency: 8,
    clipboard: { readText: vi.fn().mockResolvedValue(''), read: vi.fn(clipboardRead) }
  })
}

function sentBase64(runtimeCalls: { method: string; params: unknown }[]): string {
  const chunk = runtimeCalls.find((call) => call.method === 'clipboard.appendImageUploadChunk')
  return (chunk?.params as { contentBase64?: string } | undefined)?.contentBase64 ?? ''
}

describe('web client chat image paste', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.doUnmock('./web-runtime-client')
  })

  it("sends the paste event's own picture without reading the async clipboard", async () => {
    const runtimeCalls = recordRuntimeCalls()
    const clipboardRead = vi.fn(async () => [])
    const globals = installBrowserGlobals('Linux')
    writeStoredRuntimeEnvironment(globals.storage)
    installByteReportingFileReader(clipboardRead)
    const { installWebPreloadApi } = await import('./web-preload-api')
    installWebPreloadApi()

    await expect(
      globals.window.api.ui.saveClipboardImageAsTempFile({
        eventImage: new Blob(['event-png'], { type: 'image/png' })
      })
    ).resolves.toBe('/p.png')
    expect(clipboardRead).not.toHaveBeenCalled()
    expect(sentBase64(runtimeCalls)).toBe(Buffer.from('event-png').toString('base64'))
  })

  it('sends a drawn notes PNG as given and refuses one that is not a whole PNG', async () => {
    const runtimeCalls = recordRuntimeCalls()
    const clipboardRead = vi.fn(async () => [])
    const globals = installBrowserGlobals('Linux')
    writeStoredRuntimeEnvironment(globals.storage)
    installByteReportingFileReader(clipboardRead)
    const { installWebPreloadApi } = await import('./web-preload-api')
    installWebPreloadApi()

    await globals.window.api.ui.saveClipboardImageAsTempFile({ png: NOTES_PNG })
    expect(sentBase64(runtimeCalls)).toBe(Buffer.from(NOTES_PNG).toString('base64'))
    await expect(
      globals.window.api.ui.saveClipboardImageAsTempFile({ png: NOTES_PNG.subarray(0, 20) })
    ).rejects.toThrow('Notes image is not a PNG Orca can save.')
    expect(clipboardRead).not.toHaveBeenCalled()
  })

  it("refuses a paired server chat's attachment before sending anything", async () => {
    const runtimeCalls = recordRuntimeCalls()
    const globals = installBrowserGlobals('Linux')
    writeStoredRuntimeEnvironment(globals.storage)
    installByteReportingFileReader(async () => [])
    const { installWebPreloadApi } = await import('./web-preload-api')
    installWebPreloadApi()

    await expect(
      globals.window.api.ui.saveClipboardImageAsTempFile({
        runtimeEnvironmentId: 'env-1',
        agentSessionAttachment: { sessionId: 'chat-0001', expectedEnvironmentRuntimeId: 'rt-1' }
      })
    ).rejects.toThrow('not available in this build')
    expect(runtimeCalls).toEqual([])
  })
})

import { describe, expect, it, vi } from 'vitest'

const invoke = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => 'ok'))
vi.mock('electron', () => ({ ipcRenderer: { invoke, on: vi.fn(), removeListener: vi.fn() } }))

const {
  chatSurfaceFsBridge,
  chatSurfaceShellBridge,
  chatSurfaceUiBridge,
  chatSurfaceWorktreesBridge
} = await import('./chat-surface-bridges')

describe("the chat composer's attachment members", () => {
  it('reach the main handlers that serve them', async () => {
    const bytes = new Uint8Array([1])
    await chatSurfaceUiBridge.readClipboardPasteContent({ imageProbe: 'always' })
    await chatSurfaceShellBridge.pickAttachments()
    await chatSurfaceFsBridge.saveConvertedImage({ name: 'a.heic', bytes, destination: 'temp' })
    await chatSurfaceFsBridge.discardConvertedImages(['/tmp/a.jpg'])
    await chatSurfaceFsBridge.prepareDroppedPaths({ consumer: 'local-chat', paths: ['/a.png'] })
    await chatSurfaceFsBridge.readFileChunk({ filePath: '/a.heic', offset: 0, length: 8 })
    await chatSurfaceWorktreesBridge.retireStrandedSleepRecord({ worktreeId: 'w', paneKey: 't:l' })

    expect(invoke.mock.calls).toEqual([
      ['clipboard:readPasteContent', { imageProbe: 'always' }],
      ['shell:pickAttachments'],
      ['fs:saveConvertedImage', { name: 'a.heic', bytes, destination: 'temp' }],
      ['fs:discardConvertedImages', ['/tmp/a.jpg']],
      ['fs:prepareDroppedPaths', { consumer: 'local-chat', paths: ['/a.png'] }],
      ['fs:readFileChunk', { filePath: '/a.heic', offset: 0, length: 8 }],
      ['worktrees:retireStrandedSleepRecord', { worktreeId: 'w', paneKey: 't:l' }]
    ])
  })
})

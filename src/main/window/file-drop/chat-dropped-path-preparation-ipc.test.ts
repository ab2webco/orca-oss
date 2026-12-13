import { describe, expect, it, vi } from 'vitest'

const ipc = vi.hoisted(() => ({ handlers: new Map<string, (...args: unknown[]) => unknown>() }))

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp' },
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) =>
      ipc.handlers.set(channel, handler),
    removeHandler: (channel: string) => ipc.handlers.delete(channel)
  }
}))

const { registerChatDroppedPathPreparation } = await import('./chat-dropped-path-preparation-ipc')

function mainWindow() {
  const webContents = { isDestroyed: () => false, once: vi.fn(), on: vi.fn(), off: vi.fn() }
  return {
    webContents,
    isDestroyed: () => false,
    on: vi.fn()
  } as unknown as Electron.BrowserWindow
}

describe('fs:prepareDroppedPaths', () => {
  it("serves the main window's drops and refuses any other sender or a malformed request", async () => {
    const window = mainWindow()
    registerChatDroppedPathPreparation(window)
    const prepare = ipc.handlers.get('fs:prepareDroppedPaths')!

    await expect(
      prepare(
        { sender: window.webContents },
        { consumer: 'local-chat', paths: ['/Users/me/a.png'] }
      )
    ).resolves.toEqual({ paths: ['/Users/me/a.png'], failures: [] })
    await expect(
      prepare({ sender: {} }, { consumer: 'local-chat', paths: ['/Users/me/a.png'] })
    ).rejects.toThrow('Dropped paths must come from the owning window')
    await expect(
      prepare({ sender: window.webContents }, { consumer: 'shell', paths: ['/a'] })
    ).rejects.toThrow('Invalid dropped paths request')
  })
})

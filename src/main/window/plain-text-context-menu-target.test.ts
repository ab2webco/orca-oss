import { describe, expect, it, vi } from 'vitest'

const { ipcMain } = await vi.hoisted(async () => {
  const { EventEmitter: Emitter } = await import('node:events')
  return { ipcMain: new Emitter() }
})
vi.mock('electron', () => ({ ipcMain }))

import { plainTextContextMenuTargetChannel } from '../../shared/rich-markdown-context-menu'
import { trackPlainTextContextMenuTarget } from './plain-text-context-menu-target'

function mark(senderId: number): void {
  ipcMain.emit(plainTextContextMenuTargetChannel, { sender: { id: senderId } })
}

describe('trackPlainTextContextMenuTarget', () => {
  it('marks only the next context menu of its own renderer', () => {
    const target = trackPlainTextContextMenuTarget({ id: 7 })

    mark(8)
    expect(target.take()).toBe(false)
    mark(7)
    expect(target.take()).toBe(true)
    expect(target.take()).toBe(false)
    target.dispose()
  })

  it('forgets a mark on reset and stops listening on dispose', () => {
    const target = trackPlainTextContextMenuTarget({ id: 7 })
    mark(7)
    target.reset()
    expect(target.take()).toBe(false)

    target.dispose()
    mark(7)
    expect(target.take()).toBe(false)
    expect(ipcMain.listenerCount(plainTextContextMenuTargetChannel)).toBe(0)
  })
})

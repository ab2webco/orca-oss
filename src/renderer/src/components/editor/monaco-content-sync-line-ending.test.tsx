// @vitest-environment happy-dom
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { renderHook } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { syncContentOnMount, syncContentUpdate } from './monaco-content-sync'
import { useMonacoContentSyncBridge } from './use-monaco-content-sync-bridge'

const store = vi.hoisted(() => ({
  state: {
    openFiles: [] as { id: string; isDirty: boolean }[],
    editorDrafts: {} as Record<string, string>
  }
}))

vi.mock('@/store', () => ({
  useAppStore: { getState: () => store.state }
}))

const models: monaco.editor.ITextModel[] = []
const editors: monaco.editor.IStandaloneCodeEditor[] = []

beforeEach(() => {
  // Why: happy-dom has no canvas; Monaco only measures font widths with it.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (text: string) => ({ width: text.length * 7 })
  } as unknown as CanvasRenderingContext2D)
})

afterEach(() => {
  vi.restoreAllMocks()
  editors.splice(0).forEach((editorInstance) => editorInstance.dispose())
  models.splice(0).forEach((model) => model.dispose())
})

function createEditor(content: string): {
  model: monaco.editor.ITextModel
  editorInstance: monaco.editor.IStandaloneCodeEditor
} {
  const model = monaco.editor.createModel(content, 'plaintext')
  models.push(model)
  const editorInstance = monaco.editor.create(document.createElement('div'), { model })
  editors.push(editorInstance)
  return { model, editorInstance }
}

describe('a content sync of disk text takes the file line ending', () => {
  it.each([
    { name: 'LF over CRLF', model: 'one\r\ntwo\r\n', disk: 'one\nTWO\n', eol: '\n' },
    { name: 'CRLF over LF', model: 'one\ntwo\n', disk: 'one\r\nTWO\r\n', eol: '\r\n' },
    {
      name: 'mostly CRLF, first break LF, over CRLF',
      model: 'one\r\ntwo\r\nthree\r\n',
      disk: 'one\nTWO\r\nthree\r\nfour\r\n',
      eol: '\r\n'
    },
    { name: 'half CRLF stays LF', model: 'one\r\ntwo\r\n', disk: 'a\r\nb\n', eol: '\n' }
  ])('gives the model the ending a fresh load would: $name', ({ model, disk, eol }) => {
    const { model: textModel, editorInstance } = createEditor(model)
    const freshLoad = monaco.editor.createModel(disk, 'plaintext')
    models.push(freshLoad)

    syncContentUpdate(editorInstance, disk, 'undoable', { diskText: true })

    expect([textModel.getEOL(), freshLoad.getEOL()]).toEqual([eol, eol])
  })

  it('keeps the model ending for text that is not from disk', () => {
    const { model, editorInstance } = createEditor('one\r\ntwo\r\n')

    syncContentUpdate(editorInstance, 'one\nTWO\n')

    expect(model.getEOL()).toBe('\r\n')
  })

  it('undoes a disk ending switch as its own step before earlier edits', () => {
    const { model, editorInstance } = createEditor('one\r\ntwo\r\n')
    model.pushEditOperations([], [{ range: new monaco.Range(3, 1, 3, 1), text: 'x' }], () => null)

    syncContentUpdate(editorInstance, 'one\nTWO\nx', 'undoable', { diskText: true })
    expect(model.getValue()).toBe('one\nTWO\nx')
    model.undo()
    expect(model.getValue()).toBe('one\ntwo\nx')
    model.undo()
    expect(model.getValue()).toBe('one\r\ntwo\r\nx')
  })

  it('takes the disk ending when a retained model remounts', () => {
    const { model, editorInstance } = createEditor('one\r\ntwo\r\n')

    syncContentOnMount(editorInstance, 'one\ntwo\n', 'undoable', { diskText: true })

    expect(model.getValue()).toBe('one\ntwo\n')
  })
})

describe('the editor content bridge', () => {
  function reloadThroughBridge(isDirty: boolean): monaco.editor.ITextModel {
    store.state = { openFiles: [{ id: 'tab-1', isDirty }], editorDrafts: {} }
    const { model, editorInstance } = createEditor('one\r\ntwo\r\n')
    const { rerender } = renderHook(
      ({ content }: { content: string }) => {
        const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(editorInstance)
        const contentRef = useRef(content)
        const contentSyncModeRef = useRef<'undoable'>('undoable')
        return useMonacoContentSyncBridge({
          editorRef,
          content,
          contentRef,
          contentSyncModeRef,
          fileId: 'tab-1',
          filePath: '/repo/a.txt',
          onContentChange: () => {}
        })
      },
      { initialProps: { content: 'one\r\ntwo\r\n' } }
    )
    // A dos2unix rewrite of the file on disk reaches the tab.
    rerender({ content: 'one\ntwo\n' })
    return model
  }

  it('gives a clean tab the ending of the file it reloaded, so the next save keeps it', () => {
    const model = reloadThroughBridge(false)

    model.pushEditOperations([], [{ range: new monaco.Range(3, 1, 3, 1), text: 'x' }], () => null)

    expect(model.getValue()).toBe('one\ntwo\nx')
  })

  it('keeps the ending of a tab with unsaved edits', () => {
    expect(reloadThroughBridge(true).getEOL()).toBe('\r\n')
  })
})

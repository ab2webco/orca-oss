// @vitest-environment happy-dom
import type { Editor } from '@tiptap/react'
import { Editor as TiptapEditor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { autoFocusRichEditor } from './rich-markdown-auto-focus'
import { createIsolatedMarkdownExtensionForTests } from './isolated-markdown-extension-for-tests'

function createEditor(
  focus = vi.fn(),
  domFocus: (options?: FocusOptions) => void = vi.fn()
): Editor {
  return {
    isDestroyed: false,
    state: { selection: { eq: () => true } },
    commands: { focus },
    view: { dom: { focus: domFocus } }
  } as unknown as Editor
}

function setupScheduledFocus(
  activeElement: object | null,
  force = false
): {
  focus: ReturnType<typeof vi.fn>
  runFrame: () => void
} {
  let pendingFrame: FrameRequestCallback = () => {
    throw new Error('expected focus frame to be scheduled')
  }
  const focus = vi.fn()
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    pendingFrame = callback
    return 7
  })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  vi.stubGlobal('document', { activeElement, body: {} })
  autoFocusRichEditor(createEditor(focus), null, force)

  return {
    focus,
    runFrame: () => pendingFrame(0)
  }
}

describe('autoFocusRichEditor', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.replaceChildren()
  })

  it('returns cleanup that cancels the pending focus frame', () => {
    const cancelAnimationFrameMock = vi.fn()
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn(() => 42)
    )
    vi.stubGlobal('cancelAnimationFrame', cancelAnimationFrameMock)

    const cleanup = autoFocusRichEditor(createEditor(), null)
    cleanup()
    cleanup()

    expect(cancelAnimationFrameMock).toHaveBeenCalledTimes(1)
    expect(cancelAnimationFrameMock).toHaveBeenCalledWith(42)
  })

  it('focuses the editor when the frame fires with neutral focus', () => {
    const { focus, runFrame } = setupScheduledFocus(null)
    runFrame()

    expect(focus).toHaveBeenCalledWith('start', { scrollIntoView: false })
  })

  it('honors an explicit focus handoff', () => {
    const { focus, runFrame } = setupScheduledFocus({}, true)
    runFrame()

    expect(focus).toHaveBeenCalledWith('start', { scrollIntoView: false })
  })

  it('claims DOM focus synchronously on an explicit handoff', () => {
    const root = document.createElement('div')
    const editorDom = document.createElement('div')
    editorDom.tabIndex = -1
    root.append(editorDom)
    document.body.append(root)
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn(() => 11)
    )
    vi.stubGlobal('cancelAnimationFrame', vi.fn())

    autoFocusRichEditor(createEditor(vi.fn(), editorDom.focus.bind(editorDom)), root, true)

    expect(root.contains(document.activeElement)).toBe(true)
  })

  it('leaves DOM focus alone for an ordinary lazy mount', () => {
    const domFocus = vi.fn()
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn(() => 12)
    )
    vi.stubGlobal('cancelAnimationFrame', vi.fn())

    autoFocusRichEditor(createEditor(vi.fn(), domFocus), null, false)

    expect(domFocus).not.toHaveBeenCalled()
  })

  it('does not run deferred focus after an explicit handoff expires', () => {
    let runFrame: FrameRequestCallback = () => {}
    let requestActive = true
    const focus = vi.fn()
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      runFrame = callback
      return 13
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())

    autoFocusRichEditor(createEditor(focus), null, true, () => requestActive)
    requestActive = false
    runFrame(0)

    expect(focus).not.toHaveBeenCalled()
  })

  it('does not steal focus from other controls outside the editor', () => {
    const { focus, runFrame } = setupScheduledFocus({})
    runFrame()

    expect(focus).not.toHaveBeenCalled()
  })

  // ORCA-1528: the mount frame ran after a caret was placed at the paragraph end and moved it to
  // the start, so the next Enter split the paragraph there.
  it('keeps a caret placed before the frame fires', () => {
    const element = document.createElement('div')
    document.body.append(element)
    const editor = new TiptapEditor({
      element,
      extensions: [StarterKit, createIsolatedMarkdownExtensionForTests()],
      content: 'First line of prose\nsecond line of prose\n\n## Next section',
      contentType: 'markdown'
    })
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback)
      return frames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())

    autoFocusRichEditor(editor as unknown as Editor, element)
    const paragraphEnd = editor.state.doc.firstChild!.nodeSize - 1
    editor.commands.setTextSelection(paragraphEnd)
    frames.shift()!(0)

    expect(editor.state.selection.from).toBe(paragraphEnd)
    editor.destroy()
  })
})

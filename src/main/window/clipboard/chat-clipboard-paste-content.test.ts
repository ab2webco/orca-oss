import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ clipboard: {} }))

const { readClipboardPasteContent } = await import('./chat-clipboard-paste-content')

function reader(formats: Record<string, string>, text = '', html = '') {
  return {
    readText: async () => text,
    readHtml: async () => html,
    availableFormats: async () => Object.keys(formats),
    readBuffer: async (format: string) => Buffer.from(formats[format] ?? '', 'utf8'),
    has: async (format: string) => format in formats
  }
}

describe('readClipboardPasteContent', () => {
  it('reads the text, the copied files and the link HTML of one paste', async () => {
    const content = await readClipboardPasteContent(
      { linkHtml: true },
      false,
      reader(
        { 'text/uri-list': 'file:///home/me/a%20b.png\nfile:///home/me/c.txt\n' },
        'notes',
        '<a href="https://example.com">x</a>'
      ),
      'linux'
    )

    expect(content).toEqual({
      text: 'notes',
      filePaths: ['/home/me/a b.png', '/home/me/c.txt'],
      linkHtml: '<a href="https://example.com">x</a>',
      hasImage: null
    })
  })

  it('lists every file Finder copied, not only the first', async () => {
    const plist =
      '<plist><array><string>/Users/me/one.png</string><string>/Users/me/two &amp; more.pdf</string></array></plist>'
    const content = await readClipboardPasteContent(
      {},
      false,
      reader({ NSFilenamesPboardType: plist, 'public.file-url': 'file:///Users/me/one.png' }),
      'darwin'
    )

    expect(content.filePaths).toEqual(['/Users/me/one.png', '/Users/me/two & more.pdf'])
  })

  it('says an image is there only when asked to look', async () => {
    const formats = { 'image/png': 'png' }

    await expect(
      readClipboardPasteContent({}, false, reader(formats), 'linux')
    ).resolves.toMatchObject({ hasImage: null })
    await expect(
      readClipboardPasteContent({ imageProbe: 'without-text' }, false, reader(formats), 'linux')
    ).resolves.toMatchObject({ hasImage: true })
  })

  it('gives a text-only sender the text and nothing else', async () => {
    const content = await readClipboardPasteContent(
      { linkHtml: true, imageProbe: 'always' },
      true,
      reader(
        { 'text/uri-list': 'file:///home/me/a.png', 'image/png': 'png' },
        'hi',
        '<a href="x">'
      ),
      'linux'
    )

    expect(content).toEqual({ text: 'hi', filePaths: [], linkHtml: '', hasImage: null })
  })
})

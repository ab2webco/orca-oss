import type { ILink } from '@xterm/xterm'
import { describe, expect, it, vi } from 'vitest'
import { createTerminalLinkTestDoubles } from './terminal-link-handlers-test-fixtures'
import { createProviderSetup, makeBufferLine } from './terminal-link-provider-buffer-fixtures'
import {
  flushAsyncWork,
  flushDoubleRaf,
  installTerminalLinkTestEnvironment,
  setPlatform
} from './terminal-link-handlers-test-harness'

const doubles = createTerminalLinkTestDoubles()
const { storeState, openFileMock, setPendingEditorRevealMock } = doubles

vi.mock('@/store', () => ({
  useAppStore: {
    getState: () => storeState
  }
}))

vi.mock('@/lib/language-detect', () => ({
  detectLanguage: (filePath: string) => (filePath.endsWith('.md') ? 'markdown' : 'plaintext')
}))

vi.mock('@/lib/worktree-activation', () => ({
  activateAndRevealWorktree: vi.fn()
}))

vi.mock('@/lib/connection-context', () => ({
  getConnectionId: vi.fn(() => null)
}))

installTerminalLinkTestEnvironment(doubles)

describe('terminal file links open at the line the tool printed', () => {
  it.each([
    ["Build file '/repo/app/build.gradle' line: 6", '/repo/app/build.gradle', 6, null],
    ['boom at /repo/lib/run.pl line 3.', '/repo/lib/run.pl', 3, null],
    [
      'PHP Warning:  Undefined variable $y in /repo/web/a.php on line 12',
      '/repo/web/a.php',
      12,
      null
    ],
    ['./deploy.sh: line 7: foo: command not found', '/repo/deploy.sh', 7, null],
    ['see src/foo.ts#L10C5 for the cause', '/repo/src/foo.ts', 10, 5]
  ])('opens %j at its line', async (lineText, filePath, line, column) => {
    setPlatform('Macintosh')
    const { provider } = createProviderSetup(
      [makeBufferLine(lineText)],
      new Map([[filePath, true]])
    )

    const links = await new Promise<ILink[]>((resolve) => {
      provider.provideLinks(1, (provided) => resolve(provided ?? []))
    })
    expect(links).toHaveLength(1)
    links[0]!.activate?.(
      { metaKey: true, ctrlKey: false, shiftKey: false } as MouseEvent,
      links[0]!.text
    )
    await flushAsyncWork()
    await flushDoubleRaf()

    expect(openFileMock).toHaveBeenCalledWith(expect.objectContaining({ filePath }), {
      forceContentReload: true
    })
    expect(setPendingEditorRevealMock).toHaveBeenLastCalledWith({
      filePath,
      fileId: filePath,
      line,
      column: column ?? 1,
      matchLength: 0
    })
  })
})

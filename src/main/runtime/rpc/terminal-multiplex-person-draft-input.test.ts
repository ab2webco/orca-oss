import { describe, expect, it, vi } from 'vitest'
import type { OrcaRuntimeService } from '../orca-runtime'
import {
  TerminalStreamOpcode,
  decodeTerminalStreamFrame,
  encodeTerminalStreamFrame,
  encodeTerminalStreamText
} from '../../../shared/terminal-stream-protocol'
import {
  sendDesktopMultiplexSubscribe,
  startDesktopMultiplexSubscribe
} from './terminal-multiplex-test-harness'

// Why (ORCA-1162): a paired client's keystrokes reach the host through this stream, so the
// host's mail pointer only knows a person holds a draft if delivered input is noted here.
async function typeOnPairedClient(
  sendTerminal: OrcaRuntimeService['sendTerminal'],
  text: string
): Promise<ReturnType<typeof vi.fn>> {
  const notePersonTerminalInput = vi.fn()
  const harness = startDesktopMultiplexSubscribe({ sendTerminal, notePersonTerminalInput })
  await vi.waitFor(() => expect(harness.handlers.has(0)).toBe(true))
  sendDesktopMultiplexSubscribe(harness.handlers)
  await vi.waitFor(() => expect(harness.handlers.has(7)).toBe(true))
  harness.handlers.get(7)?.(
    decodeTerminalStreamFrame(
      encodeTerminalStreamFrame({
        opcode: TerminalStreamOpcode.Input,
        streamId: 7,
        seq: 2,
        payload: encodeTerminalStreamText(text)
      })
    )!
  )
  await vi.waitFor(() => expect(sendTerminal).toHaveBeenCalledOnce())
  await new Promise((resolve) => setTimeout(resolve, 0))
  return notePersonTerminalInput
}

describe('terminal multiplex input and the person draft (ORCA-1162)', () => {
  it('notes keystrokes the host accepted against the stream PTY', async () => {
    const sendTerminal = vi
      .fn()
      .mockResolvedValue({ handle: 'terminal-1', accepted: true, bytesWritten: 5 })
    const noted = await typeOnPairedClient(
      sendTerminal as unknown as OrcaRuntimeService['sendTerminal'],
      'draft'
    )
    expect(noted).toHaveBeenCalledWith('pty-1', 'draft', 'remote-client')
  })

  it('does not note keystrokes the host refused', async () => {
    const sendTerminal = vi
      .fn()
      .mockResolvedValue({ handle: 'terminal-1', accepted: false, bytesWritten: 0 })
    const noted = await typeOnPairedClient(
      sendTerminal as unknown as OrcaRuntimeService['sendTerminal'],
      'draft'
    )
    expect(noted).not.toHaveBeenCalled()
  })
})

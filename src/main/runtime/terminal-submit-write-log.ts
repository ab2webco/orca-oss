import { createLocalFileSink, type LocalFileSink } from '../observability/local-file-sink'
import type {
  TerminalSubmitByteForm,
  TerminalSubmitWriteSource
} from '../../shared/terminal-submit-byte'

/**
 * One NDJSON line per write that carries a submit byte into an agent pane
 * (ORCA-1663), so the next unasked submit names its injector. Never the text:
 * only where it came from, its byte form and length, and the pane's state.
 */
export type TerminalSubmitWriteRecord = {
  at: string
  source: TerminalSubmitWriteSource
  handle: string | null
  form: TerminalSubmitByteForm
  length: number
  msSinceKeystroke: number | null
  agentBusy: boolean | null
}

export type TerminalSubmitWriteLog = {
  push: (record: TerminalSubmitWriteRecord) => void
  close: () => void
}

const LOG_MAX_BYTES = 1024 * 1024
const LOG_MAX_FILES = 2

export function createTerminalSubmitWriteLog(filePath: string): TerminalSubmitWriteLog {
  let sink: LocalFileSink | null = null
  let failed = false
  return {
    push: (record) => {
      if (failed) {
        return
      }
      try {
        sink ??= createLocalFileSink({ filePath, maxBytes: LOG_MAX_BYTES, maxFiles: LOG_MAX_FILES })
        sink.push(record)
      } catch {
        // A read-only profile must not break typing.
        failed = true
      }
    },
    close: () => {
      try {
        sink?.close()
      } catch {
        // Closing at shutdown is best effort.
      }
      sink = null
    }
  }
}

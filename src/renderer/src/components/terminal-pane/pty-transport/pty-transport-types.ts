// ORCA-1718 stand-in: our PTY transport, plus upstream's optional host-change hook ours never fires.
import type { PtyTransport as OurPtyTransport } from '../pty-transport-types'

export type PtyTransport = OurPtyTransport & {
  /** Notifies when the execution host is learned or changes after bind, e.g. from attach metadata. */
  onExecutionHostChange?: (listener: () => void) => () => void
}

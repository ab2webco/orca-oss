// ORCA-1718 stand-in: our terminal already refreshes the macOS IME input context, so the chat shares it.
export {
  refreshTerminalImeInputContext,
  scheduleNextFrame
} from '../../terminal-ime-input-context-refresh'

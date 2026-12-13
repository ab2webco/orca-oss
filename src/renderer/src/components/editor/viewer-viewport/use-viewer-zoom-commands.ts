// ORCA-1718 stand-in: our build routes no app zoom commands (Cmd/Ctrl +, -, 0) to viewers, so there is nothing to listen for.
import type { PanZoomViewport } from './use-pan-zoom-viewport'

export function useViewerZoomCommands(
  _panZoom: PanZoomViewport,
  _priority: 'pane' | 'popup'
): void {}

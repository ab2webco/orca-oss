import { vi } from 'vitest'

// Why both: xterm's WidthCache measures on OffscreenCanvas when the global exists, and happy-dom 20.14+ defines it.
export function stubXtermMeasureCanvas(): void {
  const context = { measureText: () => ({ width: 10 }) }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as unknown as CanvasRenderingContext2D
  )
  if (typeof OffscreenCanvas !== 'undefined') {
    vi.spyOn(OffscreenCanvas.prototype, 'getContext').mockReturnValue(
      context as unknown as OffscreenCanvasRenderingContext2D
    )
  }
}

// ORCA-1718 stand-in: upstream's pan/zoom viewport with its use-pan-zoom-wheel module folded in, since that file is not ported.
import type React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getPinchZoomFactor, getWheelDeltaPixels } from './image-viewer-zoom'
import {
  type PanZoomInsets,
  type PanZoomPoint,
  type PanZoomSize,
  type PanZoomView,
  containPanZoomView,
  getFittedPanZoomView,
  getMaxPanZoom,
  getMinPanZoom,
  getPanZoomFitScale,
  getPanZoomViewOffset,
  isPointOnPanZoomContent,
  panView,
  zoomViewAt
} from '../../../../../shared/document-preview/pan-zoom-view'

export type PanZoomCursor = 'zoom-in' | 'zoom-out' | 'grab' | 'grabbing'

export type PanZoomViewport = {
  canvas: HTMLDivElement | null
  setCanvas: (canvas: HTMLDivElement | null) => void
  canvasHandlers: Pick<
    React.HTMLAttributes<HTMLDivElement>,
    'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onLostPointerCapture'
  >
  /** What a click or drag would do here; null when it does nothing. */
  cursor: PanZoomCursor | null
  /** Rendered pixels per content unit; 1 is actual size. */
  scale: number
  /** Zoom relative to fit (1 is fitted, <1 zoomed out, >1 zoomed in). */
  zoom: number
  offset: PanZoomPoint | null
  isFitted: boolean
  canZoomIn: boolean
  canZoomOut: boolean
  zoomBy: (factor: number) => void
  fit: () => void
  showActualSize: () => void
}

type PanZoomGeometry = {
  content: PanZoomSize
  viewport: PanZoomSize
  fitScale: number
  contain: boolean
  insets?: PanZoomInsets
}

type SetView = React.Dispatch<React.SetStateAction<PanZoomView | null>>

type PointerGesture = {
  pointerId: number
  start: PanZoomPoint
  last: PanZoomPoint
  pan: boolean
  alt: boolean
  moved: boolean
}

/** Movement under this many pixels still counts as a click. */
const CLICK_SLOP = 4
// Pinch zoom back to the fit lands near, not on, 1.
const FIT_ZOOM_EPSILON = 1e-3
const NO_INSETS: Partial<PanZoomInsets> = {}

// A pane resize can leave a contained view past the new edges.
function settleView(view: PanZoomView, geometry: PanZoomGeometry): PanZoomView {
  return geometry.contain ? containPanZoomView(view, geometry) : view
}

function currentView(current: PanZoomView | null, geometry: PanZoomGeometry): PanZoomView {
  return settleView(current ?? getFittedPanZoomView(geometry.content), geometry)
}

function panBy(geometry: PanZoomGeometry, setView: SetView, delta: PanZoomPoint): void {
  const bounds = geometry.contain ? geometry.viewport : null
  setView((current) => {
    const from = currentView(current, geometry)
    const scale = geometry.fitScale * from.zoom
    return panView(from, delta, scale, geometry.content, bounds, geometry.insets)
  })
}

function zoomAt(
  geometry: PanZoomGeometry,
  setView: SetView,
  nextZoom: (from: PanZoomView) => number,
  anchor: PanZoomPoint = { x: geometry.viewport.width / 2, y: geometry.viewport.height / 2 }
): void {
  setView((current) => {
    const from = currentView(current, geometry)
    return zoomViewAt({ ...geometry, view: from, nextZoom: nextZoom(from), anchor })
  })
}

function usePanZoomAltHeld(active: boolean): [boolean, (held: boolean) => void] {
  const [altHeld, setAltHeld] = useState(false)
  useEffect(() => {
    if (!active) {
      return
    }
    const onKey = (event: KeyboardEvent): void => setAltHeld(event.altKey)
    const onBlur = (): void => setAltHeld(false)
    const listening = new AbortController()
    const { signal } = listening
    window.addEventListener('keydown', onKey, { capture: true, signal })
    window.addEventListener('keyup', onKey, { capture: true, signal })
    window.addEventListener('blur', onBlur, { signal })
    return () => listening.abort()
  }, [active])
  return [altHeld, setAltHeld]
}

function usePanZoomViewportSize(canvas: HTMLDivElement | null): PanZoomSize | null {
  const [viewport, setViewport] = useState<PanZoomSize | null>(null)
  useEffect(() => {
    if (!canvas) {
      return
    }
    const observer = new ResizeObserver(() =>
      setViewport({ width: canvas.clientWidth, height: canvas.clientHeight })
    )
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [canvas])
  return viewport
}

/** Wheel pans and pinch (Ctrl+wheel) zooms at the cursor; with `metaZooms`, ⌘+wheel zooms too. */
function usePanZoomWheel(
  canvas: HTMLDivElement | null,
  geometry: PanZoomGeometry | null,
  setView: SetView,
  metaZooms: boolean
): void {
  useEffect(() => {
    if (!canvas || !geometry) {
      return
    }
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault()
      if (event.ctrlKey || (metaZooms && event.metaKey)) {
        const rect = canvas.getBoundingClientRect()
        const factor = getPinchZoomFactor(event.deltaY, event.deltaMode)
        zoomAt(geometry, setView, (from) => from.zoom * factor, {
          x: event.clientX - rect.left,
          y: event.clientY - rect.top
        })
        return
      }
      // Shift+wheel needs an axis swap on Windows/Linux; macOS already supplies horizontal deltas.
      const sideways = event.shiftKey && event.deltaX === 0
      const deltaX = getWheelDeltaPixels(event.deltaX, event.deltaMode)
      const deltaY = getWheelDeltaPixels(event.deltaY, event.deltaMode)
      panBy(geometry, setView, sideways ? { x: -deltaY, y: 0 } : { x: -deltaX, y: -deltaY })
    }
    // Non-passive so pinch can cancel browser zoom.
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [canvas, geometry, metaZooms, setView])
}

/** Fit, wheel/pinch zoom at the cursor, click to toggle fit and actual size, and Alt-drag to pan. */
export function usePanZoomViewport({
  content,
  upscale = false,
  contain = false,
  fitPadding,
  insets,
  actualSizeClickZoom,
  zoomedDragPans = false,
  metaWheelZooms = false,
  onClickOutsideContent: onOutside
}: {
  content: PanZoomSize | null
  upscale?: boolean
  contain?: boolean
  fitPadding?: number
  insets?: PanZoomInsets
  actualSizeClickZoom?: number
  zoomedDragPans?: boolean
  metaWheelZooms?: boolean
  onClickOutsideContent?: () => void
}): PanZoomViewport {
  // State, not a ref: a dialog's portal canvas mounts after this component's first effects.
  const [canvas, setCanvas] = useState<HTMLDivElement | null>(null)
  const gestureRef = useRef<PointerGesture | null>(null)
  const viewport = usePanZoomViewportSize(canvas)
  const [manualView, setManualView] = useState<PanZoomView | null>(null)
  const [dragging, setDragging] = useState(false)
  const [altHeld, setAltHeld] = usePanZoomAltHeld(canvas !== null)

  const [viewContent, setViewContent] = useState(content)
  if (viewContent?.width !== content?.width || viewContent?.height !== content?.height) {
    setViewContent(content)
    setManualView(null)
  }

  const { top = 0, right = 0, bottom = 0, left = 0 } = insets ?? NO_INSETS
  const geometry = useMemo<PanZoomGeometry | null>(() => {
    if (!content || !viewport) {
      return null
    }
    const resolved = top || right || bottom || left ? { top, right, bottom, left } : undefined
    const fitScale = getPanZoomFitScale(content, viewport, fitPadding, upscale, resolved)
    return { content, viewport, fitScale, contain, insets: resolved }
  }, [content, viewport, fitPadding, upscale, contain, top, right, bottom, left])

  const fallbackView = manualView ?? (content ? getFittedPanZoomView(content) : null)
  const view = geometry ? currentView(manualView, geometry) : fallbackView
  const scale = geometry && view ? geometry.fitScale * view.zoom : 0
  const offset = geometry && view ? getPanZoomViewOffset(view, geometry.viewport, scale) : null

  usePanZoomWheel(canvas, geometry, setManualView, metaWheelZooms)

  // Zoom commands before the image has a size are dropped; no chat viewer sends one that early.
  const zoomBy = useCallback(
    (factor: number) => geometry && zoomAt(geometry, setManualView, (from) => from.zoom * factor),
    [geometry]
  )
  const showActualSize = useCallback(
    () => geometry && zoomAt(geometry, setManualView, () => 1 / geometry.fitScale),
    [geometry]
  )
  const fit = useCallback(() => setManualView(null), [])

  // Like Chromium's image view: a click flips between the fit and actual size at the cursor.
  const atFit = !view || Math.abs(view.zoom - 1) < FIT_ZOOM_EPSILON
  const fitIsActualSize = !geometry || Math.abs(geometry.fitScale - 1) < FIT_ZOOM_EPSILON
  const clickZoom = geometry && (fitIsActualSize ? actualSizeClickZoom : 1 / geometry.fitScale)
  const toggleZoomAt = useCallback(
    (anchor: PanZoomPoint) => {
      if (!geometry) {
        return
      }
      if (!atFit) {
        fit()
      } else if (clickZoom) {
        zoomAt(geometry, setManualView, () => clickZoom, anchor)
      }
    },
    [atFit, clickZoom, fit, geometry]
  )

  const endDrag = useCallback(() => {
    gestureRef.current = null
    setDragging(false)
  }, [])
  const canvasHandlers = useMemo<PanZoomViewport['canvasHandlers']>(() => {
    const ownGesture = (event: React.PointerEvent): PointerGesture | null =>
      gestureRef.current?.pointerId === event.pointerId ? gestureRef.current : null
    return {
      onPointerDown: (event) => {
        // A second finger joins nothing: only the first pointer drives the gesture.
        if (event.button !== 0 || gestureRef.current || (!geometry && !onOutside)) {
          return
        }
        event.currentTarget.setPointerCapture(event.pointerId)
        const point = { x: event.clientX, y: event.clientY }
        // Touch and pen have no Alt key, so they keep dragging to pan.
        const pan =
          event.altKey ||
          event.pointerType === 'touch' ||
          event.pointerType === 'pen' ||
          (zoomedDragPans && !atFit)
        const { pointerId, altKey: alt } = event
        gestureRef.current = { pointerId, start: point, last: point, pan, alt, moved: false }
        setDragging(pan)
      },
      onPointerMove: (event) => {
        setAltHeld(event.altKey)
        const gesture = ownGesture(event)
        if (gesture && !gesture.moved) {
          const { x, y } = gesture.start
          gesture.moved = Math.hypot(event.clientX - x, event.clientY - y) >= CLICK_SLOP
        }
        if (!gesture?.pan || !geometry) {
          return
        }
        const last = gesture.last
        gesture.last = { x: event.clientX, y: event.clientY }
        panBy(geometry, setManualView, { x: event.clientX - last.x, y: event.clientY - last.y })
      },
      onPointerUp: (event) => {
        const gesture = ownGesture(event)
        if (!gesture) {
          return
        }
        endDrag()
        const moved = Math.hypot(event.clientX - gesture.start.x, event.clientY - gesture.start.y)
        if (gesture.alt || gesture.moved || moved >= CLICK_SLOP) {
          return
        }
        const rect = event.currentTarget.getBoundingClientRect()
        const point = { x: event.clientX - rect.left, y: event.clientY - rect.top }
        const onContent =
          geometry && offset && isPointOnPanZoomContent(point, offset, geometry.content, scale)
        if (onOutside && !onContent) {
          onOutside()
        } else {
          toggleZoomAt(point)
        }
      },
      onPointerCancel: (event) => ownGesture(event) && endDrag(),
      onLostPointerCapture: (event) => ownGesture(event) && endDrag()
    }
  }, [atFit, endDrag, geometry, offset, onOutside, scale, setAltHeld, toggleZoomAt, zoomedDragPans])

  let cursor: PanZoomCursor | null = null
  if (dragging) {
    cursor = 'grabbing'
  } else if (altHeld) {
    cursor = 'grab'
  } else if (geometry && view && (!atFit || clickZoom)) {
    // Zoom is relative to the fit, so a click's target is clickZoom from the fit and 1 otherwise.
    const targetZoom = atFit ? (clickZoom ?? 1) : 1
    cursor = targetZoom > view.zoom ? 'zoom-in' : 'zoom-out'
  }

  return {
    canvas,
    setCanvas,
    canvasHandlers,
    cursor,
    scale,
    zoom: view?.zoom ?? 1,
    offset,
    isFitted: manualView === null,
    canZoomIn: !!geometry && !!view && view.zoom < getMaxPanZoom(geometry.fitScale),
    canZoomOut: !!geometry && !!view && view.zoom > getMinPanZoom(geometry.fitScale),
    zoomBy,
    fit,
    showActualSize
  }
}

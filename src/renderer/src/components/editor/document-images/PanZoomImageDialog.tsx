// ORCA-1718 stand-in: upstream's pan/zoom image dialog on our DialogContent (no media surface or busy prop), with the canvas surface inlined.
import React, { useRef, useState } from 'react'
import { useComposedRefs } from 'radix-ui/internal'
import { ChevronLeft, ChevronRight, Copy, Maximize, X, ZoomIn, ZoomOut } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { cn } from '@/lib/class-names'
import {
  clipboardImageCopyErrorDescription,
  imageCopyFailedMessage
} from '@/lib/clipboard/images/clipboard-image-copy'
import { IMAGE_VIEWER_ZOOM_STEP } from '../viewer-viewport/image-viewer-zoom'
import { imageClipboardPngDataUrl } from './image-png-export'
import type { PanZoomSize } from '../../../../../shared/document-preview/pan-zoom-view'
import { usePanZoomViewport } from '../viewer-viewport/use-pan-zoom-viewport'
import { useViewerZoomCommands } from '../viewer-viewport/use-viewer-zoom-commands'
import { useImagePreviewCloseShortcut } from '../viewer-viewport/use-image-preview-close-shortcut'

// Upstream's `media` dialog surface: the whole window, no card chrome, no scale bounce.
const MEDIA_SURFACE_CLASS =
  'inset-0 h-dvh w-screen max-w-none translate-x-0 translate-y-0 gap-0 overflow-hidden rounded-none border-0 bg-transparent p-0 shadow-none data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100 sm:max-w-none dark:border-0 dark:bg-transparent dark:shadow-none'

const CURSOR_CLASS = {
  'zoom-in': 'cursor-zoom-in',
  'zoom-out': 'cursor-zoom-out',
  grab: 'cursor-grab',
  grabbing: 'cursor-grabbing'
} as const

type PanZoomImageDialogProps = Omit<
  React.ComponentProps<typeof DialogContent>,
  'children' | 'className' | 'showCloseButton' | 'onOpenAutoFocus'
> & {
  open: boolean
  onOpenChange: (open: boolean) => void
  src: string | null | undefined
  size?: PanZoomSize | null
  title: string
  showTitle?: boolean
  background?: string
  fallback?: React.ReactNode
  loadingFallback?: React.ReactNode
  toolbarActions?: React.ReactNode
  onPrevious?: (() => void) | null
  onNext?: (() => void) | null
  imageKey?: string
  stepStatus?: React.ReactNode
  liveContent?: React.ReactNode
  gallery?: boolean
  onImageError?: () => void
  onImageLoad?: () => void
  busy?: boolean
}

async function copyImageAsPng(
  src: string,
  size: PanZoomSize,
  background: string | undefined
): Promise<void> {
  try {
    await window.api.ui.writeClipboardImage(
      await imageClipboardPngDataUrl(src, size, background ?? null)
    )
    toast.success(translate('auto.components.editor.PanZoomImageDialog.copiedPng', 'Copied as PNG'))
  } catch (error) {
    toast.error(imageCopyFailedMessage(), {
      description: clipboardImageCopyErrorDescription(error)
    })
  }
}

function ToolbarButton({
  label,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { label: string }): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={label} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

export function PanZoomImageDialog({
  open,
  onOpenChange,
  src,
  size,
  title,
  showTitle = false,
  background,
  fallback,
  loadingFallback,
  toolbarActions,
  onPrevious,
  onNext,
  imageKey,
  stepStatus,
  liveContent,
  gallery = false,
  onImageError,
  onImageLoad,
  onCloseAutoFocus,
  onKeyDown,
  onEscapeKeyDown,
  onInteractOutside,
  busy = false,
  ref: forwardedRef,
  ...contentProps
}: PanZoomImageDialogProps): React.JSX.Element {
  const openerRef = useRef<Element | null>(null)
  const close = () => onOpenChange(false)
  const ref = useComposedRefs(useImagePreviewCloseShortcut(close, open, busy), forwardedRef)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        {...contentProps}
        ref={ref}
        className={MEDIA_SURFACE_CLASS}
        overlayClassName="bg-black/80"
        showCloseButton={false}
        onEscapeKeyDown={(event) => (busy ? event.preventDefault() : onEscapeKeyDown?.(event))}
        onInteractOutside={(event) => (busy ? event.preventDefault() : onInteractOutside?.(event))}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          const step =
            event.key === 'ArrowLeft' ? onPrevious : event.key === 'ArrowRight' ? onNext : undefined
          const modified = event.altKey || event.metaKey || event.ctrlKey
          if (step && !event.defaultPrevented && !modified) {
            event.preventDefault()
            step()
          }
        }}
        onOpenAutoFocus={(event) => {
          // Dialogs without triggers need an explicit opener for focus restoration.
          openerRef.current = document.activeElement
          // Toolbar focus opens a tooltip that would consume the first Escape.
          if (event.currentTarget instanceof HTMLElement) {
            event.preventDefault()
            event.currentTarget.focus()
          }
        }}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event)
          if (event.defaultPrevented) {
            return
          }
          event.preventDefault()
          const opener = openerRef.current
          // Do not reclaim focus from a replacement modal.
          if (
            opener instanceof HTMLElement &&
            opener.isConnected &&
            useAppStore.getState().activeModal === 'none'
          ) {
            opener.focus({ preventScroll: true })
          }
        }}
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        {/* Mount with dialog content, and again per image, so each starts fitted. */}
        <PanZoomImageCanvas
          key={imageKey ?? src ?? title}
          src={src}
          size={size}
          title={title}
          showTitle={showTitle}
          background={background}
          fallback={fallback}
          loadingFallback={loadingFallback}
          toolbarActions={toolbarActions}
          onPrevious={onPrevious}
          onNext={onNext}
          stepStatus={stepStatus}
          gallery={gallery}
          onImageError={onImageError}
          onImageLoad={onImageLoad}
          onClose={close}
          closeOnBackdrop={!busy}
        />
        {liveContent}
      </DialogContent>
    </Dialog>
  )
}

type PanZoomImageCanvasProps = Omit<
  PanZoomImageDialogProps,
  | keyof React.ComponentProps<typeof DialogContent>
  | 'open'
  | 'onOpenChange'
  | 'imageKey'
  | 'liveContent'
  | 'busy'
> & { title: string; onClose: () => void; closeOnBackdrop: boolean }

function PanZoomImageCanvas({
  src,
  size,
  title,
  showTitle,
  background,
  fallback,
  loadingFallback,
  toolbarActions,
  onPrevious,
  onNext,
  stepStatus,
  gallery,
  onImageError,
  onImageLoad,
  onClose,
  closeOnBackdrop
}: PanZoomImageCanvasProps): React.JSX.Element {
  const t = useTranslate()
  const [loaded, setLoaded] = useState<{ src: string; size: PanZoomSize } | null>(null)
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  // The source whose load or error last fired: until then the image is still on its way.
  const [settledSrc, setSettledSrc] = useState<string | null>(null)
  const imageSrc = src && src !== failedSrc ? src : null
  const loading = loadingFallback !== undefined && imageSrc !== null && imageSrc !== settledSrc
  const content = size ?? (loaded && loaded.src === imageSrc ? loaded.size : null)
  // Fitted images stay clear of the toolbar row above them.
  const panZoom = usePanZoomViewport({
    content,
    fitPadding: 96,
    actualSizeClickZoom: 2,
    zoomedDragPans: true,
    onClickOutsideContent: closeOnBackdrop ? onClose : undefined
  })
  useViewerZoomCommands(panZoom, 'popup')
  const { cursor, offset } = panZoom
  const imageCursor = cursor === 'zoom-in' || cursor === 'zoom-out'

  return (
    <>
      <div
        ref={panZoom.setCanvas}
        data-testid="pan-zoom-image-canvas"
        className={cn(
          'absolute inset-0 touch-none overflow-hidden',
          imageSrc && cursor && !imageCursor && CURSOR_CLASS[cursor]
        )}
        {...panZoom.canvasHandlers}
      >
        {imageSrc ? (
          <img
            src={imageSrc}
            alt={title}
            draggable={false}
            className={cn(
              'absolute top-0 left-0 max-w-none select-none',
              // Hit-testable only to show the zoom cursor; presses still reach the canvas.
              imageCursor ? CURSOR_CLASS[cursor] : 'pointer-events-none',
              !offset && 'invisible'
            )}
            style={
              content && offset
                ? {
                    ...(background ? { backgroundColor: background } : undefined),
                    // Size the box rather than scale it, so an SVG redraws sharply at every zoom.
                    width: content.width * panZoom.scale,
                    height: content.height * panZoom.scale,
                    transform: `translate(${offset.x}px, ${offset.y}px)`
                  }
                : undefined
            }
            onLoad={(event) => {
              const { naturalWidth: width, naturalHeight: height } = event.currentTarget
              if (width > 0 && height > 0) {
                setLoaded({ src: imageSrc, size: { width, height } })
              }
              setSettledSrc(imageSrc)
              onImageLoad?.()
            }}
            onError={() => {
              setSettledSrc(imageSrc)
              setFailedSrc(imageSrc)
              onImageError?.()
            }}
          />
        ) : (
          <div className="flex size-full items-center justify-center">{fallback}</div>
        )}
      </div>
      {loading ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          {loadingFallback}
        </div>
      ) : null}
      {/* These dialogs can open outside the app tooltip provider. */}
      <TooltipProvider>
        <div
          className={cn(
            'pointer-events-none absolute inset-x-3 top-12 flex items-start gap-3',
            gallery && 'flex-wrap justify-end'
          )}
        >
          {showTitle ? (
            <span
              aria-hidden
              // A hit target, so a click on the title never reaches the canvas and closes it.
              className={cn(
                'pointer-events-auto truncate rounded-md border border-border bg-background px-2 py-1 text-sm text-foreground shadow-xs',
                gallery ? 'mr-auto min-w-[10ch]' : 'min-w-0'
              )}
            >
              {title}
            </span>
          ) : null}
          <div className="pointer-events-auto ml-auto flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-background p-0.5 shadow-xs">
            {onPrevious !== undefined || onNext !== undefined ? (
              <>
                <ToolbarButton
                  label={t('auto.components.editor.PanZoomImageDialog.previous', 'Previous image')}
                  data-image-step="previous"
                  disabled={!onPrevious}
                  onClick={() => onPrevious?.()}
                >
                  <ChevronLeft />
                </ToolbarButton>
                <ToolbarButton
                  label={t('auto.components.editor.PanZoomImageDialog.next', 'Next image')}
                  data-image-step="next"
                  disabled={!onNext}
                  onClick={() => onNext?.()}
                >
                  <ChevronRight />
                </ToolbarButton>
                {stepStatus}
                <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
              </>
            ) : null}
            <ToolbarButton
              label={t('auto.components.editor.PanZoomImageDialog.zoomOut', 'Zoom out')}
              disabled={!panZoom.canZoomOut}
              onClick={() => panZoom.zoomBy(1 / IMAGE_VIEWER_ZOOM_STEP)}
            >
              <ZoomOut />
            </ToolbarButton>
            <ToolbarButton
              label={t('auto.components.editor.PanZoomImageDialog.zoomIn', 'Zoom in')}
              disabled={!panZoom.canZoomIn}
              onClick={() => panZoom.zoomBy(IMAGE_VIEWER_ZOOM_STEP)}
            >
              <ZoomIn />
            </ToolbarButton>
            <ToolbarButton
              label={t('auto.components.editor.PanZoomImageDialog.fit', 'Fit to screen')}
              disabled={panZoom.isFitted}
              onClick={panZoom.fit}
            >
              <Maximize />
            </ToolbarButton>
            <ToolbarButton
              label={t('auto.components.editor.PanZoomImageDialog.copyPng', 'Copy as PNG')}
              disabled={!imageSrc || !content}
              onClick={() =>
                imageSrc && content && void copyImageAsPng(imageSrc, content, background)
              }
            >
              <Copy />
            </ToolbarButton>
            {toolbarActions}
            <ToolbarButton
              label={t('auto.components.editor.PanZoomImageDialog.close', 'Close')}
              onClick={onClose}
            >
              <X />
            </ToolbarButton>
          </div>
        </div>
      </TooltipProvider>
    </>
  )
}

// ORCA-1718 stand-in: upstream's carousel without the document PDF-export registry, which our build does not port.
import { Fragment, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { MarkdownCarouselImage } from '../../../../../shared/markdown/markdown-carousel'

type NonEmptyCarouselImages = [MarkdownCarouselImage, ...MarkdownCarouselImage[]]

type MarkdownImageCarouselProps = {
  images: NonEmptyCarouselImages
  renderImage: (image: MarkdownCarouselImage) => ReactNode
  overlayAction?: ReactNode
  activeIndex?: number
  onActiveIndexChange?: (index: number) => void
  className?: string
}

export function MarkdownImageCarousel({
  images,
  renderImage,
  overlayAction,
  activeIndex: controlledIndex,
  onActiveIndexChange,
  className
}: MarkdownImageCarouselProps): React.JSX.Element {
  const t = useTranslate()
  const [uncontrolledIndex, setUncontrolledIndex] = useState(0)
  const active = Math.max(0, Math.min(controlledIndex ?? uncontrolledIndex, images.length - 1))
  const image = images[active] ?? images[0]
  const caption = image.title?.trim() || image.alt.trim()

  const step = (delta: number): void => {
    const next = (active + delta + images.length) % images.length
    if (controlledIndex === undefined) {
      setUncontrolledIndex(next)
    }
    onActiveIndexChange?.(next)
  }

  return (
    <div
      role="region"
      aria-roledescription={t(
        'auto.components.editor.MarkdownImageCarousel.roledescription',
        'carousel'
      )}
      aria-label={t('auto.components.editor.MarkdownImageCarousel.label', 'Image carousel')}
      tabIndex={images.length > 1 ? 0 : undefined}
      onKeyDown={(event) => {
        if (
          images.length <= 1 ||
          (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') ||
          event.defaultPrevented ||
          event.altKey ||
          event.metaKey ||
          event.ctrlKey ||
          !(event.target instanceof Node) ||
          !event.currentTarget.contains(event.target)
        ) {
          return
        }
        event.preventDefault()
        event.stopPropagation()
        step(event.key === 'ArrowLeft' ? -1 : 1)
      }}
      className={cn(
        'group/carousel relative my-3 flex min-w-0 flex-col items-center gap-2 rounded-md border border-border bg-background/60 p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className
      )}
    >
      {overlayAction ? (
        <div
          data-orca-export-hide="true"
          className="absolute top-2 right-2 z-10 opacity-0 transition-opacity group-hover/carousel:opacity-100 group-focus-within/carousel:opacity-100"
        >
          {overlayAction}
        </div>
      ) : null}
      <div className="flex min-h-24 w-full items-center justify-center">
        <Fragment key={`${active}:${image.src}`}>{renderImage(image)}</Fragment>
      </div>
      {caption ? (
        <p className="m-0 max-w-full truncate text-center text-xs text-muted-foreground">
          {caption}
        </p>
      ) : null}
      {images.length > 1 ? (
        <div className="flex items-center gap-2" data-orca-export-hide="true">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('auto.components.editor.PanZoomImageDialog.previous', 'Previous image')}
            onClick={() => step(-1)}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          {/* Omit aria-live here: Radix hideOthers descends into .ProseMirror to spare live regions and mutates sibling nodes. */}
          <span className="text-xs text-muted-foreground tabular-nums">
            {active + 1} / {images.length}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('auto.components.editor.PanZoomImageDialog.next', 'Next image')}
            onClick={() => step(1)}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      ) : null}
    </div>
  )
}

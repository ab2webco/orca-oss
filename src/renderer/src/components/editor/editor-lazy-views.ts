// ORCA-1718 stand-in: the chat's attachment preview viewers, backed by our flat CsvViewer and ImageViewer and a plain audio/video player.
import { createElement, type JSX } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'

type ImageViewerProps = {
  content?: string
  byteSize?: number
  filePath: string
  mimeType?: string
}

type MediaViewerProps = { src: string; mimeType: string; filePath: string }

export const CsvViewer = lazy(() => import('./CsvViewer'))

export const ImageViewer = lazy(() =>
  import('./ImageViewer').then(({ default: OurImageViewer }) => ({
    default: ({ content = '', filePath, mimeType }: ImageViewerProps): JSX.Element =>
      createElement(OurImageViewer, { content, filePath, mimeType })
  }))
)

// Our editor has no media viewer, so the chat gets the browser's own player.
export const MediaViewer = lazy(() =>
  Promise.resolve({
    default: ({ src, mimeType, filePath }: MediaViewerProps): JSX.Element =>
      createElement(
        'div',
        { className: 'flex h-full min-h-0 items-center justify-center p-4' },
        createElement(mimeType.startsWith('audio/') ? 'audio' : 'video', {
          src,
          controls: true,
          preload: 'metadata',
          'aria-label': filePath.split(/[/\\]/).pop() || filePath,
          className: mimeType.startsWith('audio/') ? 'w-full max-w-lg' : 'max-h-full max-w-full'
        })
      )
  })
)

// ORCA-1718 stand-in: draws through our components/editor/MermaidBlock.tsx; no expand button, since our build mounts no diagram-viewer modal.
import React, { useLayoutEffect } from 'react'
import OurMermaidBlock from '@/components/editor/MermaidBlock'
import { useAppStore } from '@/store'
import { bumpMermaidViewEpoch } from './mermaid-view-epoch'

/** A diagram with the page background it was themed against. */
export type RenderedMermaidDiagram = { svg: string; background?: string }

type MermaidBlockProps = {
  content: string
  className?: string
  pendingContent?: React.ReactNode
  renderEnabled?: boolean
  onRenderComplete?: () => void
  onExpand?: (diagram: RenderedMermaidDiagram) => void
}

function usePrefersDarkDiagram(): boolean {
  const theme = useAppStore((s) => s.settings?.theme)
  return (
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  )
}

export default function MermaidBlock({
  content,
  className,
  pendingContent,
  renderEnabled = true,
  onRenderComplete
}: MermaidBlockProps): React.JSX.Element {
  const isDark = usePrefersDarkDiagram()
  const showsPendingContent = !renderEnabled && pendingContent !== undefined
  const view = showsPendingContent ? 'source' : renderEnabled ? 'diagram' : 'idle'

  useLayoutEffect(() => {
    bumpMermaidViewEpoch()
    return bumpMermaidViewEpoch
  }, [view])

  useLayoutEffect(() => {
    if (renderEnabled) {
      onRenderComplete?.()
    }
  }, [content, renderEnabled, onRenderComplete])

  if (showsPendingContent) {
    return <>{pendingContent}</>
  }
  const diagram = renderEnabled ? (
    <OurMermaidBlock content={content} isDark={isDark} />
  ) : (
    <div className="mermaid-block">
      <pre>
        <code>{content}</code>
      </pre>
    </div>
  )
  return className ? <div className={className}>{diagram}</div> : diagram
}

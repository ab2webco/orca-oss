import { useCallback, useRef, useState } from 'react'
import { EyeOff } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { useFloatingTerminalLocationDefault } from './floating-terminal-location-default'

type FloatingTerminalIconContextMenuProps = {
  children: React.ReactNode
  className?: string
  style?: React.CSSProperties
}

export function FloatingTerminalIconContextMenu({
  children,
  className,
  style
}: FloatingTerminalIconContextMenuProps): React.JSX.Element {
  const updateSettings = useAppStore((s) => s.updateSettings)
  useFloatingTerminalLocationDefault()
  const [open, setOpen] = useState(false)
  const [menuPoint, setMenuPoint] = useState({ x: 0, y: 0 })
  const reopenFrameRef = useRef<number | null>(null)

  const setTriggerRef = useCallback((node: HTMLSpanElement | null): void => {
    if (node === null) {
      if (reopenFrameRef.current !== null) {
        window.cancelAnimationFrame(reopenFrameRef.current)
        reopenFrameRef.current = null
      }
    }
  }, [])

  return (
    <>
      <span
        ref={setTriggerRef}
        className={className}
        style={style}
        data-floating-terminal-toggle
        onContextMenuCapture={(event) => {
          // Why: workspace cards use DropdownMenu anchored at the cursor for
          // right-click menus; match that style instead of Radix ContextMenu.
          event.preventDefault()
          event.stopPropagation()
          setMenuPoint({ x: event.clientX, y: event.clientY })
          setOpen(false)
          if (reopenFrameRef.current !== null) {
            window.cancelAnimationFrame(reopenFrameRef.current)
          }
          reopenFrameRef.current = window.requestAnimationFrame(() => {
            reopenFrameRef.current = null
            setOpen(true)
          })
        }}
        onContextMenu={(event) => {
          event.preventDefault()
          event.stopPropagation()
        }}
      >
        {children}
      </span>
      <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            aria-hidden
            tabIndex={-1}
            className="pointer-events-none fixed size-px opacity-0"
            style={{ left: menuPoint.x, top: menuPoint.y }}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-52" sideOffset={0} align="start">
          <DropdownMenuItem
            className="whitespace-nowrap"
            onSelect={() => {
              useAppStore.getState().recordFeatureInteraction('floating-workspace-hidden')
              void updateSettings({ floatingTerminalEnabled: false })
            }}
          >
            <EyeOff className="size-3.5" />
            {translate(
              'auto.components.floating.terminal.FloatingTerminalIconContextMenu.8e7d775287',
              'Hide Floating Workspace'
            )}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

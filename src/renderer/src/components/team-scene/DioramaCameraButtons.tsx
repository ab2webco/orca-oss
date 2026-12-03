import React, { type Ref } from 'react'
import { cn } from '@/lib/utils'
import type { DioramaCameraMode } from './team-diorama-view'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'

/**
 * The px the buttons' row covers at the scene's top, with a gap under it: `top-2` and an `h-6`
 * button. Following the lead keeps figures below it (ORCA-1561).
 */
export const DIORAMA_CAMERA_BAND = 40

/** Follow the lead or Show all, over a 3D scene's corner: Figures' diorama and the 3D Office. */
export function DioramaCameraButtons({
  mode,
  setMode,
  rowRef,
  yields = false,
  onFocusWithin
}: {
  mode: DioramaCameraMode
  setMode: (mode: DioramaCameraMode) => void
  rowRef?: Ref<HTMLDivElement>
  /** Hidden while the steward's line has no room clear of them (ORCA-1509). */
  yields?: boolean
  /** Told when focus enters or leaves the row. */
  onFocusWithin?: (focused: boolean) => void
}): React.JSX.Element {
  const modes = [
    [
      'lead',
      translate('auto.components.team-scene.TeamSceneDiorama.followLead', 'Follow the lead')
    ],
    ['all', translate('auto.components.team-scene.TeamSceneDiorama.showAll', 'Show all')]
  ] as const
  return (
    <div
      ref={rowRef}
      className={cn('absolute top-2 right-2 flex gap-1', yields && 'invisible')}
      data-scene-controls={yields ? 'yield' : 'shown'}
      onFocus={() => onFocusWithin?.(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          onFocusWithin?.(false)
        }
      }}
    >
      {modes.map(([one, label]) => (
        <Button
          key={one}
          variant="outline"
          size="xs"
          aria-pressed={mode === one}
          // Why: outline's dark fill (input/30) is ~5% white, so the WebGL scene showed through the label.
          className="aria-pressed:bg-accent dark:bg-background dark:hover:bg-accent dark:aria-pressed:bg-accent"
          onClick={() => setMode(one)}
        >
          {label}
        </Button>
      ))}
    </div>
  )
}

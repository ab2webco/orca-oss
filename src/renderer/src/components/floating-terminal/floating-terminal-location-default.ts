import { useEffect } from 'react'
import { useAppStore } from '@/store'
import type { GlobalSettings } from '../../../../shared/types'

type LocationSettings = Pick<
  Partial<GlobalSettings>,
  'floatingTerminalTriggerLocation' | 'floatingTerminalTriggerLocationDefaulted'
>

/** Moves a saved floating button to the status bar: the owner rejected floating buttons (ORCA-1652). */
export function floatingTerminalLocationDefaultUpdates(
  settings: LocationSettings
): Partial<GlobalSettings> | null {
  if (settings.floatingTerminalTriggerLocation === 'floating-button') {
    return {
      floatingTerminalTriggerLocation: 'status-bar',
      floatingTerminalTriggerLocationDefaulted: true
    }
  }
  return settings.floatingTerminalTriggerLocationDefaulted === true
    ? null
    : { floatingTerminalTriggerLocationDefaulted: true }
}

let running = false

/** Runs the move once per profile; mounted by the toggle's menu, which every location renders. */
export function useFloatingTerminalLocationDefault(): void {
  const loaded = useAppStore((s) => s.settings !== null)
  const location = useAppStore((s) => s.settings?.floatingTerminalTriggerLocation)
  const defaulted = useAppStore((s) => s.settings?.floatingTerminalTriggerLocationDefaulted)
  const updateSettings = useAppStore((s) => s.updateSettings)
  useEffect(() => {
    if (!loaded || running) {
      return
    }
    const updates = floatingTerminalLocationDefaultUpdates({
      floatingTerminalTriggerLocation: location,
      floatingTerminalTriggerLocationDefaulted: defaulted
    })
    if (!updates) {
      return
    }
    running = true
    void Promise.resolve(updateSettings(updates)).finally(() => {
      running = false
    })
  }, [loaded, location, defaulted, updateSettings])
}

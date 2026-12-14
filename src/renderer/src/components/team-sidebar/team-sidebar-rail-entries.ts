import type { GlobalSettings } from '../../../../shared/global-settings-types'

export type RailPinSettings = Partial<
  Pick<
    GlobalSettings,
    | 'showTasksButton'
    | 'showAutomationsButton'
    | 'showArtifactsButton'
    | 'showMobileButton'
    | 'railEntries'
  >
>

/** Entries the app menu and Settings already switch; the rail reads and writes the same field. */
const SWITCHED: Record<string, { key: keyof RailPinSettings; pinnedByDefault: boolean }> = {
  tasks: { key: 'showTasksButton', pinnedByDefault: true },
  automations: { key: 'showAutomationsButton', pinnedByDefault: true },
  artifacts: { key: 'showArtifactsButton', pinnedByDefault: false },
  mobile: { key: 'showMobileButton', pinnedByDefault: true }
}

/** Off the rail until pinned: every plugin page, as upstream starts its extras. */
function pinnedOnRequest(id: string): boolean {
  return id.startsWith('plugin:')
}

export function railEntryPinned(id: string, settings: RailPinSettings): boolean {
  const switched = SWITCHED[id]
  if (switched) {
    const value = settings[switched.key]
    return typeof value === 'boolean' ? value : switched.pinnedByDefault
  }
  if (pinnedOnRequest(id)) {
    return (settings.railEntries?.pinned ?? []).includes(id)
  }
  return !(settings.railEntries?.hidden ?? []).includes(id)
}

export function railEntryPinPatch(
  id: string,
  pinned: boolean,
  settings: RailPinSettings
): Partial<RailPinSettings> {
  const switched = SWITCHED[id]
  if (switched) {
    return { [switched.key]: pinned }
  }
  const toggle = (list: readonly string[] | undefined, present: boolean): string[] => {
    const rest = (list ?? []).filter((entry) => entry !== id)
    return present ? [...rest, id] : rest
  }
  const lists = settings.railEntries ?? {}
  return pinnedOnRequest(id)
    ? { railEntries: { ...lists, pinned: toggle(lists.pinned, pinned) } }
    : { railEntries: { ...lists, hidden: toggle(lists.hidden, !pinned) } }
}

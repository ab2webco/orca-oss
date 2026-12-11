import type { GlobalSettings } from '../../../../shared/global-settings-types'
import {
  resolveOrchestratorGameConfig,
  type OrchestratorGameLayer
} from '../../../../shared/orchestrator-game-config'
import {
  ORCHESTRATOR_GAME_PLAIN_SCENE_THEME as PLAIN,
  isOrchestratorGameSceneThemeKnown,
  orchestratorGameSceneThemeLabel
} from '../../../../shared/orchestrator-game-scene'
import { withOrchestratorGameProjectSceneTheme } from '../../../../shared/orchestrator-game-scene-theme-settings'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { InheritedSourceLine } from './InheritableSettingRow'
import { SettingsRow } from './SettingsFormControls'
import { orchestratorGameSourceLabel as sourceLabel } from './orchestrator-game-setting-labels'
import type { SceneThemeList } from './use-orchestrator-game-scene-themes'
import { translate } from '@/i18n/i18n'

type GameSettings = Pick<GlobalSettings, 'orchestratorGame' | 'orchestratorGameProjects'>

// Why prefixed values: a theme may be called anything, even "rotation".
const ROTATION = 'rotation'
const THEME = 'theme:'
const UNKNOWN = 'unknown:'
const UNREAD = 'unread:'

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

const rotationLabel = (): string =>
  translate('auto.components.settings.OrchestratorGameSceneThemeRow.rotation', 'Day rotation')

const plainLabel = (): string =>
  translate('auto.components.settings.OrchestratorGameSceneThemeRow.plain', 'Plain (no theme)')

// Why the runtime's matcher, one theme at a time: Otoño or Escarcha names a theme as surely as Autumn.
const themeOf = (themes: SceneThemeList | null, name: string): SceneThemeList[number] | undefined =>
  same(name, PLAIN)
    ? undefined
    : themes?.find((theme) => isOrchestratorGameSceneThemeKnown([theme], name))

/** A choice as the scene names it: Escarcha shows as Frost, the label the menu lists. */
const choiceLabelOf = (themes: SceneThemeList | null, choice: string | null): string => {
  if (choice === null) {
    return rotationLabel()
  }
  if (same(choice, PLAIN)) {
    return plainLabel()
  }
  const theme = themeOf(themes, choice)
  return theme === undefined ? choice : orchestratorGameSceneThemeLabel(theme)
}

/** The project's pinned scene theme on this machine; hidden while the scene has no themes to pick.
 *  `themes` is null while the scene cannot be read (loading, offline host, a plugin not running). */
export function OrchestratorGameSceneThemeRow({
  repoId,
  settings,
  projectLayer,
  themes,
  updateSettings
}: {
  repoId: string
  settings: GameSettings
  projectLayer: OrchestratorGameLayer | undefined
  themes: SceneThemeList | null
  updateSettings: (updates: Partial<GlobalSettings>) => void
}): React.JSX.Element | null {
  const stored = settings.orchestratorGameProjects?.[repoId]?.sceneTheme
  const below = resolveOrchestratorGameConfig({ project: projectLayer }).sceneTheme
  const applied = stored ?? below
  const themeNames = (themes ?? []).map(orchestratorGameSceneThemeLabel)
  if (themeNames.length === 0 && applied === null) {
    return null
  }
  const label = translate('auto.components.settings.OrchestratorGameSceneThemeRow.label', 'Theme')
  const named = applied === null ? undefined : themeOf(themes, applied)
  const isUnchecked = applied !== null && !same(applied, PLAIN) && named === undefined
  const isUnknown = isUnchecked && themes !== null
  const labelOf = (choice: string | null): string => choiceLabelOf(themes, choice)
  const value =
    applied === null
      ? ROTATION
      : same(applied, PLAIN)
        ? PLAIN
        : named !== undefined
          ? `${THEME}${orchestratorGameSceneThemeLabel(named)}`
          : `${themes === null ? UNREAD : UNKNOWN}${applied}`
  const isSame = (a: string, b: string): boolean =>
    same(a, b) || (themeOf(themes, a) !== undefined && themeOf(themes, a) === themeOf(themes, b))
  const store = (choice: string | null): void =>
    updateSettings({
      orchestratorGameProjects: withOrchestratorGameProjectSceneTheme(
        settings.orchestratorGameProjects,
        repoId,
        choice
      )
    })
  const onPick = (next: string): void => {
    const choice =
      next === ROTATION ? null : next.startsWith(THEME) ? next.slice(THEME.length) : next
    const isInherited = choice === null ? below === null : below !== null && isSame(choice, below)
    store(isInherited ? null : choice)
  }
  return (
    <SettingsRow
      label={label}
      description={
        <>
          <span className="block">
            {translate(
              'auto.components.settings.OrchestratorGameSceneThemeRow.description',
              "The scene's colors every day. The day rotation takes its themes and plain look in turn, one a day."
            )}
          </span>
          <InheritedSourceLine
            applied={labelOf(applied)}
            source={sourceLabel(
              stored === undefined ? (below === null ? 'default' : 'project') : 'local'
            )}
            inherited={{
              value: below ?? ROTATION,
              label: labelOf(below),
              source: sourceLabel(below === null ? 'default' : 'project')
            }}
            isOverridden={stored !== undefined}
            onReset={() => store(null)}
          />
          {below !== null ? (
            <span className="block">
              {translate(
                'auto.components.settings.OrchestratorGameSceneThemeRow.rotationOff',
                "Day rotation is off because orca.yaml commits {{value0}} for everyone on this project; Settings can't store the rotation over it.",
                { value0: labelOf(below) }
              )}
            </span>
          ) : null}
          {isUnchecked && !isUnknown ? (
            <span className="block" role="status">
              {translate(
                'auto.components.settings.OrchestratorGameSceneThemeRow.unread',
                "Settings can't read this scene's themes right now, so it can't check {{value0}}.",
                { value0: applied }
              )}
            </span>
          ) : null}
          {isUnknown ? (
            <span className="block text-destructive" role="status">
              {translate(
                'auto.components.settings.OrchestratorGameSceneThemeRow.unknown',
                'This scene has no theme called {{value0}}, so the day rotation picks one.',
                { value0: applied }
              )}
            </span>
          ) : null}
        </>
      }
      control={
        <Select value={value} onValueChange={onPick}>
          <SelectTrigger
            aria-label={label}
            title={labelOf(applied)}
            className="w-48 max-w-full *:data-[slot=select-value]:block *:data-[slot=select-value]:truncate"
            size="sm"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" side="bottom" sideOffset={4}>
            {/* Why disabled under a pinned orca.yaml: only Reset gives a choice back, no layer stores the rotation. */}
            <SelectItem value={ROTATION} disabled={below !== null}>
              {translate(
                'auto.components.settings.OrchestratorGameSceneThemeRow.rotationDefault',
                'Day rotation (default)'
              )}
            </SelectItem>
            <SelectItem value={PLAIN}>{plainLabel()}</SelectItem>
            {themeNames.map((name) => (
              <SelectItem key={name} value={`${THEME}${name}`}>
                {name}
              </SelectItem>
            ))}
            {isUnchecked && !isUnknown ? (
              <SelectItem value={value} disabled>
                {applied}
              </SelectItem>
            ) : null}
            {isUnknown ? (
              <SelectItem value={value} disabled>
                {translate(
                  'auto.components.settings.OrchestratorGameSceneThemeRow.unknownItem',
                  '{{value0}} (not in this scene)',
                  { value0: applied }
                )}
              </SelectItem>
            ) : null}
          </SelectContent>
        </Select>
      }
    />
  )
}

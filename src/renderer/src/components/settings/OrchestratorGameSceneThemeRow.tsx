import type { GlobalSettings } from '../../../../shared/global-settings-types'
import {
  resolveOrchestratorGameConfig,
  type OrchestratorGameLayer
} from '../../../../shared/orchestrator-game-config'
import { ORCHESTRATOR_GAME_PLAIN_SCENE_THEME as PLAIN } from '../../../../shared/orchestrator-game-scene'
import { withOrchestratorGameProjectSceneTheme } from '../../../../shared/orchestrator-game-scene-theme-settings'
import { SCENES } from '../../../../../resources/claude-plugins/orca-game/hooks/scenes/index'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { InheritedSourceLine } from './InheritableSettingRow'
import { SettingsRow } from './SettingsFormControls'
import { orchestratorGameSourceLabel as sourceLabel } from './orchestrator-game-setting-labels'
import type { SceneFileState } from './use-orchestrator-game-scene-file'
import { translate } from '@/i18n/i18n'

type GameSettings = Pick<GlobalSettings, 'orchestratorGame' | 'orchestratorGameProjects'>

// Why prefixed values: a theme may be called anything, even "rotation".
const ROTATION = 'rotation'
const THEME = 'theme:'
const UNKNOWN = 'unknown:'

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The English names of the scene's themes: a built-in's own, or those of the project's scene file. */
export function sceneThemeNamesOf(args: {
  scene: string
  sceneFile: string | null
  file: SceneFileState | null
}): string[] {
  const themes =
    args.sceneFile === null
      ? Object.hasOwn(SCENES, args.scene)
        ? SCENES[args.scene]!.themes
        : undefined
      : args.file?.status === 'ok'
        ? args.file.definition.themes
        : undefined
  return (themes ?? []).map((theme) =>
    typeof theme.name === 'string' ? theme.name : theme.name.en
  )
}

const rotationLabel = (): string =>
  translate('auto.components.settings.OrchestratorGameSceneThemeRow.rotation', 'Day rotation')

const plainLabel = (): string =>
  translate('auto.components.settings.OrchestratorGameSceneThemeRow.plain', 'Plain (no theme)')

const choiceLabelOf = (choice: string | null): string =>
  choice === null ? rotationLabel() : same(choice, PLAIN) ? plainLabel() : choice

/** The project's pinned scene theme on this machine; hidden while the scene has no themes to pick. */
export function OrchestratorGameSceneThemeRow({
  repoId,
  settings,
  projectLayer,
  themeNames,
  updateSettings
}: {
  repoId: string
  settings: GameSettings
  projectLayer: OrchestratorGameLayer | undefined
  themeNames: readonly string[]
  updateSettings: (updates: Partial<GlobalSettings>) => void
}): React.JSX.Element | null {
  const stored = settings.orchestratorGameProjects?.[repoId]?.sceneTheme
  const below = resolveOrchestratorGameConfig({ project: projectLayer }).sceneTheme
  const applied = stored ?? below
  if (themeNames.length === 0 && applied === null) {
    return null
  }
  const label = translate('auto.components.settings.OrchestratorGameSceneThemeRow.label', 'Theme')
  const named = applied === null ? undefined : themeNames.find((name) => same(name, applied))
  const isUnknown = applied !== null && !same(applied, PLAIN) && named === undefined
  const value =
    applied === null
      ? ROTATION
      : same(applied, PLAIN)
        ? PLAIN
        : named !== undefined
          ? `${THEME}${named}`
          : `${UNKNOWN}${applied}`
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
    const isInherited = choice === null ? below === null : below !== null && same(choice, below)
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
            applied={choiceLabelOf(applied)}
            source={sourceLabel(
              stored === undefined ? (below === null ? 'default' : 'project') : 'local'
            )}
            inherited={{
              value: below ?? ROTATION,
              label: choiceLabelOf(below),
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
                { value0: below }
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
            title={choiceLabelOf(applied)}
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

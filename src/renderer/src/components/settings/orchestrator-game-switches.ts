import { translate } from '@/i18n/i18n'

export type ToggleKey = 'band' | 'hud' | 'rewards' | 'tracker'

export const orchestratorGameSwitches = (): {
  key: ToggleKey
  label: string
  description: string
}[] => [
  {
    key: 'band',
    label: translate('auto.components.settings.OrchestratorGameSetting.band', 'Show the band'),
    description: translate(
      'auto.components.settings.OrchestratorGameSetting.bandDescription',
      'Off, Agent Teams panes run flat with the HUD off. On, they take the mode and HUD set here.'
    )
  },
  {
    key: 'hud',
    label: translate('auto.components.settings.OrchestratorGameSetting.hud', 'Teammate HUD'),
    description: translate(
      'auto.components.settings.OrchestratorGameSetting.hudDescription',
      "The advisor's alert lines above Claude's prompt, in place of Claude Code's own band."
    )
  },
  {
    key: 'rewards',
    label: translate('auto.components.settings.OrchestratorGameSetting.rewards', 'Rewards'),
    description: translate(
      'auto.components.settings.OrchestratorGameSetting.rewardsDescription',
      'XP, level-ups and celebrations when reviews merge or CI turns green.'
    )
  },
  {
    key: 'tracker',
    label: translate(
      'auto.components.settings.OrchestratorGameSetting.tracker',
      'Work item tracking'
    ),
    description: translate(
      'auto.components.settings.OrchestratorGameSetting.trackerDescription',
      'Follow the linked Plane, Jira, Linear, GitHub or GitLab item in the flow.'
    )
  }
]

import { GLOBAL_FLAGS, type CommandSpec } from '../args'

export const ORCHESTRATOR_GAME_SCENE_THEME_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['game', 'scene', 'theme'],
    summary:
      "Pin the scene's theme for this project on this machine, or go back to the day rotation",
    usage: 'orca game scene theme <name|plain|none> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'theme'],
    positionalArgs: ['theme'],
    notes: [
      "Stores orchestratorGame.sceneTheme for the calling pane's repo on this machine (Settings → the project); orca.yaml is never written.",
      "A name matches a theme of the project's scene in any language, ignoring case; plain pins its plain look; none clears this machine's choice.",
      "A name the project's scene does not have is refused and nothing is saved; the message lists the scene's themes. A host whose Orca predates this command says it is too old."
    ],
    examples: [
      'orca game scene theme Autumn',
      'orca game scene theme plain',
      'orca game scene theme none --json'
    ]
  }
]

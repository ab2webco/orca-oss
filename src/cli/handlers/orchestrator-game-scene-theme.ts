import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import type { RuntimeClient } from '../runtime-client'
import { RuntimeClientError } from '../runtime/types'
import { sceneThemeOf } from '../../shared/orchestrator-game-scene-theme'
import {
  isOrchestratorGameSceneThemeKnown,
  orchestratorGameSceneThemeLabel,
  type OrchestratorGameSceneTheme
} from '../../shared/orchestrator-game-scene'
import type { OrchestratorGameSceneThemeWrite } from '../../shared/orchestrator-game-scene-theme-settings'

const CLEAR = 'none'

// Why the pane's env: like `orca game view`, the pane's worktree names the project.
const callerOf = (): { worktreeId?: string; terminalHandle?: string } => ({
  worktreeId: process.env.ORCA_WORKTREE_ID,
  terminalHandle: process.env.ORCA_TERMINAL_HANDLE
})

const savedLineOf = (theme: string | null, result: OrchestratorGameSceneThemeWrite): string => {
  if (theme !== null) {
    return `Scene theme ${theme} saved for this project (this machine)`
  }
  return result.applied === null
    ? 'Scene theme cleared for this project (this machine); the day rotation picks one'
    : `Scene theme cleared for this project (this machine); orca.yaml's ${result.applied} still applies`
}

export const ORCHESTRATOR_GAME_SCENE_THEME_HANDLERS: Record<string, CommandHandler> = {
  'game scene theme': async ({ flags, client, json }) => {
    const raw = flags.get('theme')
    const said = typeof raw === 'string' ? raw.trim() : ''
    const theme = said.toLowerCase() === CLEAR ? null : sceneThemeOf(said)
    if (theme === null && said.toLowerCase() !== CLEAR) {
      throw new RuntimeClientError(
        'invalid_argument',
        `Name a theme of the scene, plain for its plain look, or ${CLEAR} for the day rotation.`
      )
    }
    const result = await client
      .call<OrchestratorGameSceneThemeWrite>('game.sceneTheme', { theme, ...callerOf() })
      .catch((error: unknown) => {
        if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
          throw new RuntimeClientError(
            'method_not_supported',
            "This host's Orca is too old for scene theme: update it, or set orchestratorGame.sceneTheme in orca.yaml."
          )
        }
        throw error
      })
    printResult(result, json, (one) => savedLineOf(theme, one))
  }
}

async function appliedThemeOf(
  client: RuntimeClient,
  caller: ReturnType<typeof callerOf>
): Promise<string | null> {
  try {
    const response = await client.call<OrchestratorGameSceneThemeWrite>('game.sceneTheme', caller, {
      timeoutMs: 3000
    })
    return response.result.applied
  } catch {
    // Why quiet: validate works offline, and an older host has no game.sceneTheme.
    return null
  }
}

/**
 * Why a note, never a problem: an unknown name only keeps the day rotation. Null when the theme
 * is known, unset, or Orca Lab cannot say from here.
 */
export async function sceneThemeNoteOf(
  client: RuntimeClient,
  themes: readonly OrchestratorGameSceneTheme[] | undefined
): Promise<string | null> {
  const caller = callerOf()
  if (caller.worktreeId === undefined && caller.terminalHandle === undefined) {
    return null
  }
  const applied = await appliedThemeOf(client, caller)
  if (applied === null || isOrchestratorGameSceneThemeKnown(themes, applied)) {
    return null
  }
  const names = (themes ?? []).map(orchestratorGameSceneThemeLabel)
  return names.length === 0
    ? `orchestratorGame.sceneTheme ${applied} names no theme: this scene has no themes, so it always draws its plain look`
    : `orchestratorGame.sceneTheme ${applied} is not one of this scene's themes (${names.join(', ')}); the day rotation picks one`
}

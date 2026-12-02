import { join, posix, win32 } from 'node:path'

/** A settings.json hook whose script file is gone, so Claude fails it on every matching event. */
export type DeadHookScript = {
  settingsPath: string
  event: string
  /** The hook's statusMessage when it has one, otherwise the script's file name. */
  name: string
  /** The plugin or skill folder the script lived in, when its path says so. */
  plugin: string | null
  scriptPath: string
}

const SCRIPT_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.mts',
  '.cts',
  '.sh',
  '.py',
  '.ps1',
  '.cmd',
  '.bat'
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The folder a session runs in; with it, `$CLAUDE_PROJECT_DIR` and relative scripts resolve. */
export type HookScriptContext = { projectDir: string }

const PROJECT_DIR_VARIABLE = /\$\{CLAUDE_PROJECT_DIR(?::-[^}]*)?\}|\$CLAUDE_PROJECT_DIR\b/g

// Why a whole shell word: `"$CLAUDE_PROJECT_DIR"/x.sh` split at the quote reads as the absolute `/x.sh`.
function shellWordsOf(command: string): string[] {
  return [...command.matchAll(/(?:"[^"]*"|'[^']*'|[^\s"']+)+/g)].map((match) =>
    match[0].replace(/["']/g, '')
  )
}

// Why only literal absolute paths without a context: `$HOME/...` and `${CLAUDE_PLUGIN_ROOT}/...`
// resolve at run time, so a missing file at that spelling proves nothing.
function scriptPathOf(token: string, context: HookScriptContext | undefined): string | null {
  const resolved = context ? token.replace(PROJECT_DIR_VARIABLE, () => context.projectDir) : token
  if (resolved.includes('$') || !SCRIPT_EXTENSIONS.has(win32.extname(resolved).toLowerCase())) {
    return null
  }
  if (posix.isAbsolute(resolved) || win32.isAbsolute(resolved)) {
    return resolved
  }
  // Why: Claude runs a hook in the session's folder, so a relative script resolves there.
  return context && /[\\/]/.test(resolved) ? join(context.projectDir, resolved) : null
}

function scriptPathsOf(hook: Record<string, unknown>, context?: HookScriptContext): string[] {
  const tokens: string[] = typeof hook.command === 'string' ? shellWordsOf(hook.command) : []
  if (Array.isArray(hook.args)) {
    tokens.push(...hook.args.filter((arg): arg is string => typeof arg === 'string'))
  }
  const paths = tokens.map((token) => scriptPathOf(token, context))
  return [...new Set(paths.filter((path): path is string => path !== null))]
}

/** `<...>/plugins/<id>/...`, Claude's `plugins/cache/<marketplace>/<plugin>/...`, or `skills/<name>/...`. */
export function pluginNameFromScriptPath(scriptPath: string): string | null {
  const parts = scriptPath.split(/[\\/]+/)
  const pluginsAt = parts.lastIndexOf('plugins')
  if (pluginsAt !== -1) {
    const owner = parts[pluginsAt + 1] === 'cache' ? parts[pluginsAt + 3] : parts[pluginsAt + 1]
    if (owner) {
      return owner
    }
  }
  const skillsAt = parts.lastIndexOf('skills')
  return skillsAt !== -1 ? (parts[skillsAt + 2] ? parts[skillsAt + 1] : null) : null
}

export function findDeadHookScripts(
  settingsPath: string,
  settings: unknown,
  exists: (path: string) => boolean,
  context?: HookScriptContext
): DeadHookScript[] {
  if (!isRecord(settings) || !isRecord(settings.hooks)) {
    return []
  }
  const dead: DeadHookScript[] = []
  for (const [event, definitions] of Object.entries(settings.hooks)) {
    if (!Array.isArray(definitions)) {
      continue
    }
    for (const definition of definitions) {
      const hooks = isRecord(definition) && Array.isArray(definition.hooks) ? definition.hooks : []
      for (const hook of hooks.filter(isRecord)) {
        for (const scriptPath of scriptPathsOf(hook, context)) {
          if (exists(scriptPath)) {
            continue
          }
          const name =
            typeof hook.statusMessage === 'string' && hook.statusMessage.trim().length > 0
              ? hook.statusMessage.trim()
              : win32.basename(scriptPath)
          dead.push({
            settingsPath,
            event,
            name,
            plugin: pluginNameFromScriptPath(scriptPath),
            scriptPath
          })
        }
      }
    }
  }
  return dead
}

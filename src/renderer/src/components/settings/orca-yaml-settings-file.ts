import { useCallback, useEffect, useRef, useState } from 'react'
import { parseOrcaYaml } from '../../../../shared/orca-yaml'
import type { OrcaYamlEdit } from '../../../../shared/orca-yaml-edit'
import { withOrcaYamlGameActions } from '../../../../shared/orca-yaml-game-actions-edit'
import type { OrchestratorGameAction } from '../../../../shared/orchestrator-game-actions'
import type { SshMutationExpectation } from '../../../../shared/ssh-types'
import { joinPath } from '../../lib/path'
import type { SceneFileFs } from './orchestrator-game-scene-file-io'
import { translate } from '@/i18n/i18n'

/** The file as Settings showed it ('' when missing), and its project actions. */
export type OrcaYamlGameActions = { text: string; actions: OrchestratorGameAction[] }

export type YamlFileArgs = { fs: SceneFileFs; rootPath: string; connectionId?: string }

export async function readOrcaYamlText({ fs, rootPath, connectionId }: YamlFileArgs) {
  const filePath = joinPath(rootPath, 'orca.yaml')
  try {
    return (await fs.readFile({ filePath, connectionId })).content
  } catch (error) {
    if (await fs.pathExists({ filePath, connectionId })) {
      throw error
    }
    return ''
  }
}

export async function readOrcaYamlGameActions(args: YamlFileArgs): Promise<OrcaYamlGameActions> {
  const text = await readOrcaYamlText(args)
  return { text, actions: parseOrcaYaml(text)?.orchestratorGame?.actions ?? [] }
}

/** Throws 'changed' when the file moved on since `shown`, 'invalid' or 'too-large' when the edit
 *  cannot be made; otherwise writes the edited text, creating the file if needed, and returns it. */
export async function writeOrcaYamlEdit(
  args: YamlFileArgs & {
    expectation?: SshMutationExpectation
    shown: string
    edit: (text: string) => OrcaYamlEdit
  }
): Promise<string> {
  const now = await readOrcaYamlText(args)
  if (now !== args.shown) {
    throw new Error('changed')
  }
  const edit = args.edit(now)
  if (!edit.ok) {
    throw new Error(edit.reason)
  }
  const filePath = joinPath(args.rootPath, 'orca.yaml')
  const target = { filePath, connectionId: args.connectionId, ...args.expectation }
  if (now === '' && !(await args.fs.pathExists({ filePath, connectionId: args.connectionId }))) {
    await args.fs.createFile(target)
  }
  await args.fs.writeFile({ ...target, content: edit.text })
  return edit.text
}

/** Writes only `orchestratorGame.actions`. */
export async function writeOrcaYamlGameActions(
  args: Omit<Parameters<typeof writeOrcaYamlEdit>[0], 'edit'> & {
    actions: OrchestratorGameAction[]
  }
): Promise<OrcaYamlGameActions> {
  const edit = (text: string): OrcaYamlEdit => withOrcaYamlGameActions(text, args.actions)
  return { text: await writeOrcaYamlEdit({ ...args, edit }), actions: args.actions }
}

/** What Settings says when an orca.yaml write was refused; this machine's settings stay as they were. */
export function orcaYamlWriteErrorText(error: unknown): string {
  const reason = error instanceof Error ? error.message : String(error)
  if (reason === 'changed') {
    return translate(
      'settings.gameActions.fileChanged',
      'orca.yaml changed since it was shown. Check it and try again.'
    )
  }
  if (reason === 'invalid') {
    return translate(
      'settings.gameActions.fileInvalid',
      'orca.yaml has a syntax error. Fix it before saving here.'
    )
  }
  return translate('settings.gameActions.fileFailed', 'Could not save orca.yaml: {{reason}}', {
    reason
  })
}

/** The target worktree's orca.yaml as `read` makes it, read again on window focus. */
export function useOrcaYamlFile<T>(
  args: { rootPath: string; connectionId: string | undefined; isReachable: boolean },
  read: (args: YamlFileArgs) => Promise<T>
): { file: T | null; setFile: (file: T) => void } {
  const { rootPath, connectionId, isReachable } = args
  const [file, setFile] = useState<T | null>(null)
  const request = useRef(0)
  const reload = useCallback((): void => {
    const id = ++request.current
    if (!isReachable) {
      return
    }
    void read({ fs: window.api.fs, rootPath, connectionId }).then(
      (next) => id === request.current && setFile(next),
      () => id === request.current && setFile(null)
    )
  }, [connectionId, isReachable, read, rootPath])
  useEffect(() => {
    reload()
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [reload])
  return { file, setFile }
}

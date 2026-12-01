import type {
  RuntimeWorktreeListResult,
  RuntimeWorktreePsResult,
  RuntimeWorktreeRecord
} from '../../shared/runtime-types'
import type { CommandHandler } from '../dispatch'
import { formatWorktreeList, formatWorktreePs, formatWorktreeShow, printResult } from '../format'
import { getOptionalPositiveIntegerFlag, getOptionalStringFlag } from '../flags'
import { getRequiredWorktreeSelector } from '../selectors'
import {
  assertSelectorInSessionScope,
  hostLimitOf,
  readWorktreeSessionScope,
  scopedListOf
} from '../worktree-session-scope'

/** The worktree commands that only read, each kept to an agent session's project (ORCA-970). */
export const worktreeReadHandlers: Record<string, CommandHandler> = {
  'worktree ps': async ({ flags, client, json }) => {
    const limit = getOptionalPositiveIntegerFlag(flags, 'limit')
    const scope = await readWorktreeSessionScope(client)
    const result = await client.call<RuntimeWorktreePsResult>('worktree.ps', {
      limit: hostLimitOf(scope, limit)
    })
    printResult(
      { ...result, result: scopedListOf(result.result, scope, limit) },
      json,
      formatWorktreePs
    )
  },
  'worktree list': async ({ flags, client, json }) => {
    const limit = getOptionalPositiveIntegerFlag(flags, 'limit')
    const scope = await readWorktreeSessionScope(client)
    const result = await client.call<RuntimeWorktreeListResult>('worktree.list', {
      repo: getOptionalStringFlag(flags, 'repo'),
      limit: hostLimitOf(scope, limit)
    })
    printResult(
      { ...result, result: scopedListOf(result.result, scope, limit) },
      json,
      formatWorktreeList
    )
  },
  'worktree show': async ({ flags, client, cwd, json }) => {
    const worktree = await getRequiredWorktreeSelector(flags, 'worktree', cwd, client)
    await assertSelectorInSessionScope(client, worktree)
    const result = await client.call<{ worktree: RuntimeWorktreeRecord }>('worktree.show', {
      worktree
    })
    printResult(result, json, formatWorktreeShow)
  }
}

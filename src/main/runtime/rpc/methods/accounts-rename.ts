import { z } from 'zod'
import { defineMethod, type RpcAnyMethod } from '../core'

const RenameAccountParams = z.object({
  accountId: z.string().min(1, 'Missing accountId'),
  displayName: z.string().nullable()
})

// Separate methods, as upstream has them, so a host without account names answers method_not_found.
export const ACCOUNT_RENAME_METHODS: readonly RpcAnyMethod[] = [
  defineMethod({
    name: 'accounts.renameClaude',
    params: RenameAccountParams,
    handler: async (params, { runtime }) =>
      runtime.renameManagedAccount('claude', params.accountId, params.displayName)
  }),
  defineMethod({
    name: 'accounts.renameCodex',
    params: RenameAccountParams,
    handler: async (params, { runtime }) =>
      runtime.renameManagedAccount('codex', params.accountId, params.displayName)
  })
]

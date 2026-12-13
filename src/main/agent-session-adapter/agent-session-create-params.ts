import * as z from 'zod'
import {
  AttachParams,
  CreateIntentParams
} from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-core-params'
import { Identifier } from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-identifiers'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'

// Why ours: upstream's create names no account; our callers pass the pane's managed account (ORCA-1718).
export const AccountCreateParams = lazyZodSchema(() =>
  z.union([
    AttachParams,
    CreateIntentParams.extend({
      claudeAccountId: Identifier('Invalid Claude account id').optional(),
      codexAccountId: Identifier('Invalid Codex account id').optional()
    })
  ])
)

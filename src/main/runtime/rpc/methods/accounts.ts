import { z } from 'zod'
import { defineMethod, defineStreamingMethod, type RpcAnyMethod } from '../core'
import { CLAUDE_TERMINAL_SWITCH_METHODS } from './accounts-claude-terminal-switch'
import { GLOBAL_CONFIG_METHODS } from './accounts-global-config'
import { ACCOUNT_RENAME_METHODS } from './accounts-rename'

// Why: monotonically increasing per-process counter avoids the Date.now()
// collision that fired when two near-simultaneous accounts.subscribe calls
// collided on the same millisecond and one evicted the other through
// registerSubscriptionCleanup's existing-key eviction path.
let accountsSubscriptionSeq = 0

const CodexResetTarget = z.discriminatedUnion('runtime', [
  z.object({ runtime: z.literal('host'), wslDistro: z.null() }).strict(),
  // Why: reset scope must identify one exact WSL distro; null means all slots only for selection.
  z.object({ runtime: z.literal('wsl'), wslDistro: z.string().trim().min(1).max(255) }).strict()
])

const CodexSelectionTarget = z.discriminatedUnion('runtime', [
  z.object({ runtime: z.literal('host'), wslDistro: z.null() }).strict(),
  z
    .object({
      runtime: z.literal('wsl'),
      // A null distro intentionally means all WSL selection slots.
      wslDistro: z.string().trim().min(1).max(255).nullable()
    })
    .strict()
])

const SelectAccountParams = z.object({
  accountId: z
    .union([z.string().min(1, 'Missing accountId'), z.null()])
    .transform((v) => (v === null ? null : v))
})

const SelectCodexAccountForTargetParams = SelectAccountParams.extend({
  target: CodexSelectionTarget
})

const RemoveAccountParams = z.object({
  accountId: z.string().min(1, 'Missing accountId')
})

const ClaudeWorktreeUsageParams = z.object({
  accountId: z.string().min(1, 'Missing accountId')
})

// Why the discriminant is required and has no default: an absent intent would
// read as `reassign` with no target and silently unpin every worktree to the
// system default. The IPC handler refuses it for the same reason.
// Why every field is required, mirroring ClaudeWorktreeAccountReassignment: the
// shared type is deliberately strict so a dropped field cannot read as
// "reassign to null" and unpin every worktree. A schema with optionals here
// would reopen exactly that hole across the wire.
const ClaudeWorktreeReassignBase = {
  fromAccountId: z.string().min(1, 'Missing fromAccountId'),
  closeLiveTerminals: z.boolean(),
  closeLiveTerminalAccountIds: z.array(z.string().min(1)).optional()
}
const ClaudeWorktreeReassignParams = z.discriminatedUnion('intent', [
  z.object({ ...ClaudeWorktreeReassignBase, intent: z.literal('keep-pins') }).strict(),
  z
    .object({
      ...ClaudeWorktreeReassignBase,
      intent: z.literal('reassign'),
      // null means the system default Claude login.
      toAccountId: z.string().min(1).nullable()
    })
    .strict()
])

const GetPtyOwnerParams = z
  .object({
    ptyId: z.string().min(1, 'Missing ptyId'),
    agent: z.enum(['claude', 'codex'])
  })
  .strict()

const TerminalClaudeAccountParams = z
  .object({ terminal: z.string().trim().min(1, 'Missing terminal').max(512) })
  .strict()

const CodexResetExpectedScope = z
  .object({
    target: CodexResetTarget,
    accountId: z.string().min(1, 'Missing accountId').max(512),
    accountRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    offerRevision: z.string().startsWith('v1:', 'Invalid offerRevision').max(4_096)
  })
  .strict()

const ConsumeCodexResetCreditParams = z
  .object({
    // Why: the phone owns the logical attempt key so a lost response can be
    // retried without spending a finite earned credit twice.
    idempotencyKey: z.uuid('Invalid idempotencyKey'),
    expectedScope: CodexResetExpectedScope
  })
  .strict()

const AddClaudeFromConfigDirParams = z.object({
  configDir: z.string().min(1, 'Missing configDir'),
  runtime: z.enum(['host', 'wsl']).optional(),
  wslDistro: z.string().nullish(),
  previousLegacyCredentialsSha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/, 'Invalid legacy credential digest')
    .nullable()
    .optional()
})

const AddCodexFromHomeParams = z.object({
  sourceHome: z.string().min(1, 'Missing sourceHome'),
  runtime: z.enum(['host', 'wsl']).optional(),
  wslDistro: z.string().nullish()
})

const BeginHostLoginParams = z.object({
  // Why github belongs here: `gh auth login --web` is the same shape as the two
  // agent sign-ins — a device code the user carries to a browser — and it is
  // what clears the "GitHub CLI is not authenticated" preflight issue on a host
  // whose browser the caller cannot open.
  agent: z.enum(['claude', 'codex', 'github']),
  // Why optional: absent means "add an account", present means "repair this
  // one". Clients gate it on accounts.host-reauth.v1 because an older host
  // strips it and adds a duplicate row instead of refusing.
  accountId: z.string().min(1).optional()
})

const CompleteHostLoginParams = z.object({
  sessionId: z.string().min(1, 'Missing sessionId'),
  // Codex device auth needs no code back; Claude does.
  code: z.string().min(1).nullish()
})

const CancelHostLoginParams = z.object({
  sessionId: z.string().min(1, 'Missing sessionId')
})

// Why no host path here: a custom endpoint is described entirely by values the
// caller types, so this is the one Claude add-lane a remote or web client may
// drive. The model overrides stay nullish — a blank field means "leave it to
// the endpoint's default", not an empty model name.
const AddClaudeCustomEndpointParams = z.object({
  label: z.string().min(1, 'Missing label'),
  baseUrl: z.string().min(1, 'Missing baseUrl'),
  token: z.string().min(1, 'Missing token'),
  model: z.string().nullish(),
  opusModel: z.string().nullish(),
  sonnetModel: z.string().nullish(),
  haikuModel: z.string().nullish(),
  subagentModel: z.string().nullish(),
  // Why optional: absent keeps the host vault older clients always got.
  runtime: z.enum(['host', 'wsl']).optional(),
  wslDistro: z.string().nullish()
})

// Edit counterpart of the add params. Why token is optional here: a blank token
// keeps the stored secret, so a base URL or model can be fixed without re-typing it.
const UpdateClaudeCustomEndpointParams = AddClaudeCustomEndpointParams.omit({
  runtime: true,
  wslDistro: true
}).extend({
  accountId: z.string().min(1, 'Missing accountId'),
  token: z.string().nullish()
})

const GetClaudeCustomEndpointConfigParams = z.object({
  accountId: z.string().min(1, 'Missing accountId')
})

// Why: `orca account list` prints only emails and the active ids, so it opts out
// of the forced all-provider usage refresh below — that lane bypasses the poll
// throttle and Retry-After gate and costs one serial round-trip per account.
const ListAccountsParams = z.object({
  refreshUsage: z.boolean().default(true)
})

const AccountsUnsubscribeParams = z.object({
  subscriptionId: z
    .unknown()
    .transform((value) => (typeof value === 'string' && value.length > 0 ? value : ''))
    .pipe(z.string().min(1, 'Missing subscriptionId'))
})

// Why: bridges the desktop ClaudeAccountService / CodexAccountService /
// RateLimitService into the WebSocket / local-socket RPC. Read + switch +
// remove for all clients; interactive add/re-auth flows spawn `claude login`
// / `codex login` PTYs that need a desktop browser, so they intentionally
// remain desktop-only. `accounts.addClaudeFromConfigDir` is the exception: it
// captures an already-authenticated CLAUDE_CONFIG_DIR (no PTY) so the local
// `orca account add` CLI can register accounts on a headless host; it is gated
// to the local runtime connection, never a mobile device token. See #1438.
export const ACCOUNT_METHODS: readonly RpcAnyMethod[] = [
  defineMethod({
    name: 'accounts.list',
    params: ListAccountsParams,
    handler: async (params, { runtime }) => {
      // Why: ensure the snapshot reflects the latest provider state before
      // returning. Desktop polling pauses when the window is unfocused and
      // inactive-account caches only fill on AccountsPane open, so without
      // this the mobile UI would render stale nulls / zeroes.
      if (params.refreshUsage) {
        await runtime.refreshAccountsForMobile()
      }
      await runtime.reportEndedClaudeLogins()
      return runtime.getAccountsSnapshot()
    }
  }),
  defineMethod({
    // Why: accounts.list blocks behind provider usage refreshes; CLI callers
    // need the cached roster + quota without risking a stall on broken auth.
    // The offline stored-login read is what fails a dead login before a launch picks it.
    name: 'accounts.snapshot',
    params: null,
    handler: async (_params, { runtime }) => {
      await runtime.reportEndedClaudeLogins()
      return runtime.getAccountsSnapshot()
    }
  }),
  defineMethod({
    name: 'accounts.getPtyOwner',
    params: GetPtyOwnerParams,
    handler: async (params, { runtime }) =>
      runtime.getManagedPtyAccountOwner(params.ptyId, params.agent)
  }),
  defineMethod({
    // Why a terminal handle and not a ptyId: the caller asking "which account is
    // this pane on" can prove a handle, and answering from the global `active`
    // selection instead is the ORCA-175 defect this method exists to remove.
    name: 'accounts.terminalClaudeAccount',
    params: TerminalClaudeAccountParams,
    handler: async (params, { runtime }) => runtime.getTerminalClaudeAccount(params.terminal)
  }),
  defineMethod({
    name: 'accounts.selectClaude',
    params: SelectAccountParams,
    handler: async (params, { runtime }) => runtime.selectClaudeAccount(params.accountId)
  }),
  defineMethod({
    // Why read-only and separate from the reassign it feeds on desktop: a
    // refused switch names no holder, and a client that cannot close terminals
    // still needs to say which worktree is in the way (ORCA-350).
    name: 'accounts.claudeWorktreeUsage',
    params: ClaudeWorktreeUsageParams,
    handler: async (params, { runtime }) => runtime.getClaudeAccountWorktreeUsage(params.accountId)
  }),
  defineMethod({
    // Why this joined the usage report: both answer "what does removing this
    // account cost", and the pins they move live wherever the agent runs. A
    // client that refused outright for a server-hosted account made every
    // action that must clear a pin first impossible off the local runtime.
    name: 'accounts.reassignClaudeWorktrees',
    params: ClaudeWorktreeReassignParams,
    handler: async (params, { runtime }) => runtime.reassignClaudeWorktreeAccounts(params)
  }),
  defineMethod({
    name: 'accounts.selectCodex',
    params: SelectAccountParams,
    handler: async (params, { runtime }) => runtime.selectCodexAccount(params.accountId)
  }),
  defineMethod({
    // Why: old hosts silently strip unknown target fields from selectCodex.
    // A distinct RPC makes version skew fail before it can clear the host slot.
    name: 'accounts.selectCodexForTarget',
    params: SelectCodexAccountForTargetParams,
    handler: async (params, { runtime }) =>
      runtime.selectCodexAccountForTarget(params.accountId, params.target)
  }),
  defineMethod({
    name: 'accounts.consumeCodexResetCredit',
    params: ConsumeCodexResetCreditParams,
    handler: async (params, { runtime }) =>
      runtime.consumeCodexRateLimitResetCredit(params.idempotencyKey, params.expectedScope)
  }),
  defineMethod({
    name: 'accounts.removeClaude',
    params: RemoveAccountParams,
    handler: async (params, { runtime }) => runtime.removeClaudeAccount(params.accountId)
  }),
  defineMethod({
    name: 'accounts.removeCodex',
    params: RemoveAccountParams,
    handler: async (params, { runtime }) => runtime.removeCodexAccount(params.accountId)
  }),
  defineMethod({
    name: 'accounts.addClaudeFromConfigDir',
    params: AddClaudeFromConfigDirParams,
    handler: async (params, { runtime, clientKind }) => {
      // Why: capturing a host filesystem path is local-socket-only; paired
      // mobile and remote-runtime tokens must never read host credential paths.
      if (clientKind !== undefined) {
        throw new Error('Adding Claude accounts is only available on the Orca Lab host runtime.')
      }
      return runtime.addClaudeAccountFromConfigDir(params.configDir, {
        runtime: params.runtime,
        wslDistro: params.wslDistro ?? null,
        previousLegacyCredentialsSha256: params.previousLegacyCredentialsSha256
      })
    }
  }),
  defineMethod({
    // Why a remote client may drive this while addClaudeFromConfigDir stays
    // host-only: the sign-in has a human in the middle, and the directory it
    // writes into is chosen by the host. The caller supplies no path — only the
    // provider name, and later the code the user copied from the sign-in page.
    name: 'accounts.beginHostLogin',
    params: BeginHostLoginParams,
    handler: async (params, { runtime }) =>
      runtime.beginHostAccountLogin(params.agent, params.accountId ?? null)
  }),
  defineMethod({
    name: 'accounts.completeHostLogin',
    params: CompleteHostLoginParams,
    handler: async (params, { runtime }) =>
      runtime.completeHostAccountLogin(params.sessionId, params.code ?? null)
  }),
  defineMethod({
    name: 'accounts.cancelHostLogin',
    params: CancelHostLoginParams,
    handler: async (params, { runtime }) => {
      runtime.cancelHostAccountLogin(params.sessionId)
      return { cancelled: true }
    }
  }),
  defineMethod({
    // Why this one has no clientKind guard while the two above do: those capture
    // a filesystem path on the account-owning host, so a paired client could aim
    // them at credentials it must never read. This one carries no path, which is
    // what lets a headless server be given a Z.ai-style endpoint from the web
    // client or a paired desktop.
    name: 'accounts.addCustomEndpoint',
    params: AddClaudeCustomEndpointParams,
    handler: async (params, { runtime }) => runtime.addClaudeCustomEndpointAccount(params)
  }),
  defineMethod({
    // Why these two ride the same exemption as the add above: neither carries a
    // host path, and the read deliberately answers without the stored token.
    name: 'accounts.getCustomEndpointConfig',
    params: GetClaudeCustomEndpointConfigParams,
    handler: async (params, { runtime }) =>
      runtime.getClaudeCustomEndpointAccountConfig(params.accountId)
  }),
  defineMethod({
    name: 'accounts.updateCustomEndpoint',
    params: UpdateClaudeCustomEndpointParams,
    handler: async (params, { runtime }) => runtime.updateClaudeCustomEndpointAccount(params)
  }),
  ...GLOBAL_CONFIG_METHODS,
  defineMethod({
    name: 'accounts.addCodexFromHome',
    params: AddCodexFromHomeParams,
    handler: async (params, { runtime, clientKind }) => {
      if (clientKind !== undefined) {
        throw new Error('Adding Codex accounts is only available on the Orca Lab host runtime.')
      }
      return runtime.addCodexAccountFromHome(params.sourceHome, {
        runtime: params.runtime,
        wslDistro: params.wslDistro ?? null
      })
    }
  }),
  // Why: streaming counterpart so mobile usage bars refresh in place when the
  // desktop's 5-minute rate-limit poll completes or when the user switches
  // accounts on either side. Mirrors the notifications.subscribe pattern.
  defineStreamingMethod({
    name: 'accounts.subscribe',
    params: null,
    handler: async (_params, { runtime, connectionId }, emit) => {
      await new Promise<void>((resolve) => {
        const unsubscribe = runtime.onAccountsChanged((snapshot) => {
          emit({ type: 'snapshot', snapshot })
        })

        // Why: scope the id by connectionId so two sockets from the same
        // device (host + accounts screen) cannot evict each other through
        // registerSubscriptionCleanup's "existing key" branch, and append a
        // per-process counter so two concurrent subscribes on the same
        // socket also can't collide.
        const seq = ++accountsSubscriptionSeq
        const subscriptionId = `accounts-${connectionId ?? 'inproc'}-${seq}`
        runtime.registerSubscriptionCleanup(
          subscriptionId,
          () => {
            unsubscribe()
            emit({ type: 'end' })
            resolve()
          },
          connectionId
        )

        // Why: emit the current snapshot synchronously so the phone has
        // something to render immediately, then refresh only stale data.
        // Connection cutovers replay this subscription and must not turn the
        // manual-force lane into an unbounded provider-fetch loop.
        emit({ type: 'ready', subscriptionId, snapshot: runtime.getAccountsSnapshot() })
        void runtime.refreshAccountsForMobileSubscriber()
      })
    }
  }),
  ...CLAUDE_TERMINAL_SWITCH_METHODS,
  ...ACCOUNT_RENAME_METHODS,
  defineMethod({
    name: 'accounts.unsubscribe',
    params: AccountsUnsubscribeParams,
    handler: async (params, { runtime }) => {
      runtime.cleanupSubscription(params.subscriptionId)
      return { unsubscribed: true }
    }
  })
]

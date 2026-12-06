import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RpcClient } from '../transport/rpc-client'
import type { RpcResponse } from '../transport/types'
import { relaunchAccountRowsOf, relaunchOnAccountActionsOf } from './relaunch-on-account'
import { useNewTabAccount } from './use-new-tab-account'

vi.mock('lucide-react-native', () => ({
  Check: 'Check',
  RotateCcw: 'RotateCcw',
  UserRound: 'UserRound'
}))

const ok = (result: unknown): RpcResponse =>
  ({ id: 'x', ok: true, result, _meta: { runtimeId: 'rt' } }) as RpcResponse
const T = 1_700_000_000_000
const snapshot = {
  claude: {
    accounts: [
      { id: 'tok-1', email: 'one@acme.dev', longLivedTokenSetAt: T },
      { id: 'tok-2', email: 'two@acme.dev', longLivedTokenSetAt: T }
    ],
    activeAccountId: 'tok-1'
  },
  codex: { accounts: [], activeAccountId: null },
  rateLimits: {
    claude: null,
    codex: null,
    inactiveClaudeAccounts: [],
    inactiveCodexAccounts: [],
    claudeAccountAuth: ['tok-1', 'tok-2'].map((accountId) => ({
      accountId,
      state: 'authenticated',
      token: { state: 'verified', checkedAt: T }
    }))
  }
}

type Hook = ReturnType<typeof useNewTabAccount>

describe('useNewTabAccount', () => {
  const mounted: { renderer?: ReactTestRenderer } = {}
  afterEach(() => {
    act(() => mounted.renderer?.unmount())
    mounted.renderer = undefined
  })

  async function setup(supported: boolean) {
    const sendRequest = vi.fn(async () => ok(snapshot))
    const client = { sendRequest } as unknown as RpcClient
    const seen: Hook[] = []
    function Probe() {
      seen.push(useNewTabAccount({ client, supported, open: true }))
      return null
    }
    await act(async () => {
      mounted.renderer = create(createElement(Probe))
    })
    return { sendRequest, hook: () => seen.at(-1)! }
  }

  it('lists the accounts with the default marked, and sends the picked one', async () => {
    const { hook } = await setup(true)
    const section = hook().sectionOf('claude')!
    expect(section.actions.map((one) => one.label)).toEqual([
      'one@acme.dev (default)',
      'two@acme.dev'
    ])
    expect(hook().paramsFor('claude-agent-teams')).toEqual({})

    await act(async () => section.actions[1].onPress())
    expect(hook().paramsFor('claude-agent-teams')).toEqual({ claudeAccountId: 'tok-2' })
    expect(hook().paramsFor('gemini')).toEqual({})
  })

  it('stays hidden and sends nothing on a host without the capability', async () => {
    const { hook, sendRequest } = await setup(false)
    expect(sendRequest).not.toHaveBeenCalled()
    expect(hook().sectionOf('claude')).toBeNull()
  })
})

describe('restart on account', () => {
  it('appears only for a Claude or Codex tab on a host that takes the account', () => {
    const onPress = vi.fn()
    expect(
      relaunchOnAccountActionsOf({ supported: true, launchAgent: 'claude', onPress })
    ).toHaveLength(1)
    expect(
      relaunchOnAccountActionsOf({ supported: false, launchAgent: 'claude', onPress })
    ).toEqual([])
    expect(
      relaunchOnAccountActionsOf({ supported: true, launchAgent: undefined, onPress })
    ).toEqual([])
  })

  it('lists one row per account and picks its id', () => {
    const onPick = vi.fn()
    const rows = relaunchAccountRowsOf(
      {
        provider: 'claude',
        accounts: [
          {
            id: 'tok-2',
            email: 'two@acme.dev',
            label: 'two@acme.dev (Acme)',
            usedPercent: 40,
            weeklyPercent: null
          }
        ],
        defaultId: null
      },
      onPick
    )
    rows[0].onPress()
    expect(rows[0]).toMatchObject({ label: 'two@acme.dev (Acme)', hint: '40% of session used' })
    expect(onPick).toHaveBeenCalledWith('tok-2')
    expect(relaunchAccountRowsOf(null, onPick)[0].loading).toBe(true)
  })
})

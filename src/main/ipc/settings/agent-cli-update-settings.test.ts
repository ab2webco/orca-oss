// Ours: upstream's version drives its sqlite-backed settings handler; this one checks the same
// write rule on the function settings:set applies.
import { expect, it } from 'vitest'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { normalizeAgentCliUpdateWrite } from './agent-cli-update-settings-write'

const written = (args: Partial<GlobalSettings>) => {
  const copy = { ...args }
  normalizeAgentCliUpdateWrite(copy)
  return copy
}

it('writes both representations and never takes a renderer prompt claim', () => {
  expect(written({ agentCliUpdateMode: 'auto', agentCliAutoUpdatePromptSeen: true })).toEqual({
    agentCliUpdateMode: 'auto',
    checkAgentCliUpdates: true
  })
  expect(written({ checkAgentCliUpdates: false })).toEqual({
    agentCliUpdateMode: 'off',
    checkAgentCliUpdates: false
  })
  expect(written({ checkAgentCliUpdates: true })).toEqual({
    agentCliUpdateMode: 'remind',
    checkAgentCliUpdates: true
  })
  expect(written({ agentCliUpdateMode: 'off' })).toEqual({
    agentCliUpdateMode: 'off',
    checkAgentCliUpdates: false
  })
})

it('leaves writes that do not touch CLI updates alone', () => {
  expect(written({ theme: 'dark' })).toEqual({ theme: 'dark' })
})

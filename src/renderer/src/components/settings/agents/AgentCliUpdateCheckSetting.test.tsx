// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import { getDefaultSettings } from '../../../../../shared/constants'
import { AgentCliUpdateCheckSetting } from './AgentCliUpdateCheckSetting'

// Ours: upstream's AgentsPane.cli-updates test against the row in its own file, with our default settings.
const createGlobalSettingsFixture = (_overrides: object) => getDefaultSettings('/home/user')

const initial = useAppStore.getState()
afterEach(() => {
  vi.useRealTimers()
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(initial, true)
})
function show() {
  const save = vi.fn(async () => {})
  useAppStore.setState({ updateSettingsOrThrow: save })
  render(<AgentCliUpdateCheckSetting settings={createGlobalSettingsFixture({})} />)
  return save
}
it('defaults to reminders and saves the compatible mode pair', async () => {
  const save = show()
  expect(screen.getByRole('radio', { name: 'Update reminder', checked: true })).toBeTruthy()
  fireEvent.click(screen.getByRole('radio', { name: 'Auto-update' }))
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith({ agentCliUpdateMode: 'auto', checkAgentCliUpdates: true })
  )
  fireEvent.click(screen.getByRole('radio', { name: 'Off' }))
  expect(save).toHaveBeenCalledWith({ agentCliUpdateMode: 'off', checkAgentCliUpdates: false })
})
it('keeps the paired host reminder switch editable without a policy', () => {
  vi.stubGlobal('__ORCA_WEB_CLIENT__', true)
  const save = show()
  expect(screen.queryByRole('radio', { name: 'Auto-update' })).toBeNull()
  expect(screen.getByRole('radio', { name: 'Update reminder', checked: true })).toBeTruthy()
  fireEvent.click(screen.getByRole('radio', { name: 'Off' }))
  expect(save).toHaveBeenCalledWith({ checkAgentCliUpdates: false })
})
// Upstream's team-policy lock case is not carried: our auth status has no team policy, so the row
// is never locked here (orca-profiles.ts OrcaCloudCapabilities is flags and refreshedAt only).

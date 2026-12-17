// @vitest-environment happy-dom
// ORCA-1783 review A3: the first run's choice step waited on "checking" forever when the project's
// SSH or paired host never answered the agent probe; it must show the row unchecked and retry it.

import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const APP = {
  activeWorktreeId: 'repo::/w/app',
  preflightStatusChecked: true,
  preflightStatus: { git: { installed: true } },
  refreshPreflightStatus: vi.fn(async () => undefined),
  settings: { defaultTuiAgent: 'claude' }
}
vi.mock('@/store', () => ({
  useAppStore: (select: (state: typeof APP) => unknown) => select(APP)
}))
vi.mock('@/hooks/useAgentDetectionTarget', () => ({
  useAgentDetectionTargetForWorktree: () => ({ kind: 'ssh', connectionId: 'build-box' })
}))
const DETECTION = {
  detectedIds: null as string[] | null,
  detectionFailed: false,
  refresh: vi.fn(async () => [] as string[])
}
vi.mock('@/hooks/useDetectedAgents', () => ({
  useDetectedAgents: () => ({ ...DETECTION, isLoading: false, isRefreshing: false })
}))

import { useOnboardingReadiness } from './onboarding-readiness'

beforeEach(() => {
  DETECTION.detectedIds = null
  DETECTION.detectionFailed = false
  DETECTION.refresh.mockClear()
  APP.refreshPreflightStatus.mockClear()
})

describe('useOnboardingReadiness', () => {
  it('waits while the first probe of the host is out', () => {
    const { result } = renderHook(() => useOnboardingReadiness())
    expect(result.current.agents).toEqual({ kind: 'checking' })
  })

  it('shows the agents of a host that did not answer as unchecked, and Retry probes it again', () => {
    DETECTION.detectionFailed = true
    const { result } = renderHook(() => useOnboardingReadiness())
    expect(result.current.agents).toEqual({ kind: 'unknown' })
    expect(result.current.claude).toEqual({ kind: 'unknown' })
    result.current.retry()
    expect(DETECTION.refresh).toHaveBeenCalledTimes(1)
    expect(APP.refreshPreflightStatus).toHaveBeenCalledWith({ force: true })
  })
})

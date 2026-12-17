// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, values?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(values?.[name] ?? ''))
}))

import { RestartMembersNotice } from './RestartMembersNotice'

function withMembers(liveMembers: unknown): void {
  ;(window as unknown as { api: unknown }).api = { pty: { management: { liveMembers } } }
}

afterEach(() => cleanup())

describe('RestartMembersNotice (ORCA-1766)', () => {
  it('names the members a restart would stop and says Cancel keeps them', async () => {
    withMembers(
      vi.fn().mockResolvedValue({
        members: [
          { sessionId: 'pty-1', name: 'ORCA-1766' },
          { sessionId: 'pty-2', name: 'ORCA-1770' }
        ]
      })
    )
    render(<RestartMembersNotice />)

    await waitFor(() => expect(screen.getByTestId('restart-live-members')).toBeTruthy())
    expect(screen.getByText('Members still working would stop: 2')).toBeTruthy()
    expect(screen.getByText('ORCA-1766')).toBeTruthy()
    expect(screen.getByText('ORCA-1770')).toBeTruthy()
    expect(screen.getByText(/Cancel keeps them running/)).toBeTruthy()
  })

  it('shows nothing when no member works, or when the host cannot say', async () => {
    const none = vi.fn().mockResolvedValue({ members: [] })
    withMembers(none)
    const { container, rerender } = render(<RestartMembersNotice />)
    await waitFor(() => expect(none).toHaveBeenCalled())
    expect(container.textContent).toBe('')

    withMembers(vi.fn().mockRejectedValue(new Error('older host')))
    rerender(<RestartMembersNotice key="again" />)
    await Promise.resolve()
    expect(container.textContent).toBe('')
  })
})

describe('DaemonActionDialog with live members (ORCA-1766)', () => {
  const api = (pending: 'restart' | 'killAll') => ({
    pending,
    setPending: vi.fn(),
    busyKind: null,
    isBusy: false,
    runRestart: vi.fn(),
    runKillAll: vi.fn(),
    runConfirmed: vi.fn()
  })

  it('names the members in the restart confirmation but not in kill-all', async () => {
    const liveMembers = vi.fn().mockResolvedValue({
      members: [{ sessionId: 'pty-1', name: 'ORCA-1766' }]
    })
    withMembers(liveMembers)
    const { DaemonActionDialog } = await import('./useDaemonActions')

    const restart = render(<DaemonActionDialog api={api('restart')} />)
    await waitFor(() => expect(screen.getByText('ORCA-1766')).toBeTruthy())
    restart.unmount()
    cleanup()

    liveMembers.mockClear()
    render(<DaemonActionDialog api={api('killAll')} />)
    await Promise.resolve()
    expect(screen.queryByText('ORCA-1766')).toBeNull()
    expect(liveMembers).not.toHaveBeenCalled()
  })
})

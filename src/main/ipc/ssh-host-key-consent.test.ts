import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = await vi.hoisted(async () => {
  const { createSshIpcMocks } = await import('./ssh-ipc-module-mocks')
  return createSshIpcMocks()
})

vi.mock('../ssh/ssh-config-host-picker', () => mocks.sshConfigHostPicker)
vi.mock('electron', () => mocks.electron)
vi.mock('./ssh-pty-output-intake-registry', () => mocks.sshPtyOutputIntakeRegistry)
vi.mock('../ssh/ssh-connection-store', () => mocks.sshConnectionStore)
vi.mock('../ssh/ssh-connection-manager', () => mocks.sshConnectionManager)
vi.mock('../ssh/ssh-relay-deploy', () => mocks.sshRelayDeploy)
vi.mock('../ssh/ssh-relay-reset', () => mocks.sshRelayReset)
vi.mock('../ssh/ssh-channel-multiplexer', () => mocks.sshChannelMultiplexer)
vi.mock('../providers/ssh-pty-provider', () => mocks.sshPtyProvider)
vi.mock('../providers/ssh-filesystem-provider', () => mocks.sshFilesystemProvider)
vi.mock('./pty', () => mocks.pty)
vi.mock('../providers/ssh-filesystem-dispatch', () => mocks.sshFilesystemDispatch)
vi.mock('../providers/ssh-git-provider', () => mocks.sshGitProvider)
vi.mock('../providers/ssh-git-dispatch', () => mocks.sshGitDispatch)
vi.mock('../ssh/ssh-port-forward', () => mocks.sshPortForward)
vi.mock('../ssh/ssh-port-scanner', () => mocks.sshPortScanner)

import { registerSshHandlers } from './ssh'
import type { SshConnectionCallbacks } from '../ssh/ssh-connection'
import type { SshHostKeyPrompt } from '../../shared/ssh-types'
import { createSshIpcHarness } from './ssh-ipc-test-harness'

const prompt: SshHostKeyPrompt = {
  host: 'example.com',
  port: 2222,
  keyType: 'ssh-ed25519',
  fingerprint: 'SHA256:abc'
}

describe('SSH host key consent over IPC', () => {
  const harness = createSshIpcHarness(mocks)
  const { handlers, mockWindow } = harness

  beforeEach(harness.reset)
  afterEach(() => {
    vi.useRealTimers()
  })

  function callbacks(): SshConnectionCallbacks {
    return mocks.mockConnectionManager.callbacksRef.current as SshConnectionCallbacks
  }

  function sentRequest(): { requestId: string; kind: string; hostKey?: SshHostKeyPrompt } {
    const call = mockWindow.webContents.send.mock.calls.find(
      ([channel]) => channel === 'ssh:credential-request'
    )
    return call?.[1]
  }

  it('shows the key in the renderer and connects only on an explicit accept', async () => {
    const answer = callbacks().onHostKeyConsent!('ssh-1', prompt)

    const request = sentRequest()
    expect(request).toMatchObject({ targetId: 'ssh-1', kind: 'host-key', hostKey: prompt })
    await handlers.get('ssh:submitCredential')!(null, {
      requestId: request.requestId,
      value: 'accept'
    })

    await expect(answer).resolves.toBe(true)
  })

  it('refuses when the prompt is dismissed', async () => {
    const answer = callbacks().onHostKeyConsent!('ssh-1', prompt)

    await handlers.get('ssh:submitCredential')!(null, {
      requestId: sentRequest().requestId,
      value: null
    })

    await expect(answer).resolves.toBe(false)
  })

  it('refuses when nobody answers before the prompt times out', async () => {
    vi.useFakeTimers()
    const answer = callbacks().onHostKeyConsent!('ssh-1', prompt)

    await vi.advanceTimersByTimeAsync(120_000)

    await expect(answer).resolves.toBe(false)
    expect(mockWindow.webContents.send).toHaveBeenCalledWith('ssh:credential-resolved', {
      requestId: sentRequest().requestId
    })
  })

  it('refuses at once when no window can show the prompt', async () => {
    registerSshHandlers(harness.mockStore as never, () => null)

    await expect(callbacks().onHostKeyConsent!('ssh-1', prompt)).resolves.toBe(false)
  })
})

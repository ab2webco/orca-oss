// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SshCredentialRequest } from '../../../../shared/ssh-types'
import { SshHostKeyDialog } from './SshHostKeyDialog'

const removeRequest = vi.fn()

vi.mock('@/store', () => ({
  useAppStore: (selector: (state: unknown) => unknown) =>
    selector({
      sshTargetLabels: new Map([['ssh-1', 'Build box']]),
      removeSshCredentialRequest: removeRequest
    })
}))

vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({
    onOpenChange,
    children
  }: {
    onOpenChange: (open: boolean) => void
    children: React.ReactNode
  }) => (
    <div>
      <button type="button" data-testid="dismiss" onClick={() => onOpenChange(false)} />
      {children}
    </div>
  ),
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}))

const request: SshCredentialRequest = {
  requestId: 'req-1',
  targetId: 'ssh-1',
  kind: 'host-key',
  detail: 'example.com:2222',
  hostKey: {
    host: 'example.com',
    port: 2222,
    keyType: 'ssh-ed25519',
    fingerprint: 'SHA256:2bUH3UYJYRVA9Kd7mUFxk1XdPNRvLMf2ElYSEsVcy1E'
  }
}

describe('SshHostKeyDialog', () => {
  let host: HTMLDivElement
  let root: Root
  const submitCredential = vi.fn(async () => undefined)

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    submitCredential.mockClear()
    removeRequest.mockClear()
    Object.assign(window, { api: { ssh: { submitCredential } } })
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    act(() => root.render(<SshHostKeyDialog request={request} />))
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  function button(name: string): HTMLButtonElement {
    const found = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === name)
    if (!found) {
      throw new Error(`no ${name} button`)
    }
    return found
  }

  async function click(target: HTMLElement): Promise<void> {
    await act(async () => {
      target.click()
    })
  }

  it('shows the target, address, key type and fingerprint, with refuse before accept', () => {
    expect(host.textContent).toContain("Orca has no record of Build box's host key.")
    expect(host.textContent).toContain('example.com:2222')
    expect(host.textContent).toContain('ssh-ed25519')
    expect(host.textContent).toContain(request.hostKey!.fingerprint)
    const labels = Array.from(host.querySelectorAll('button')).map((b) => b.textContent)
    expect(labels.indexOf('Cancel')).toBeLessThan(labels.indexOf('Trust and connect'))
  })

  it('trusts the key only through the accept button', async () => {
    await click(button('Trust and connect'))
    expect(submitCredential).toHaveBeenCalledWith({ requestId: 'req-1', value: 'accept' })
    expect(removeRequest).toHaveBeenCalledWith('req-1')
  })

  it('refuses on Cancel and on dismiss', async () => {
    await click(button('Cancel'))
    expect(submitCredential).toHaveBeenLastCalledWith({ requestId: 'req-1', value: null })

    act(() =>
      root.render(<SshHostKeyDialog key="req-2" request={{ ...request, requestId: 'req-2' }} />)
    )
    await click(host.querySelector<HTMLElement>('[data-testid="dismiss"]')!)
    expect(submitCredential).toHaveBeenLastCalledWith({ requestId: 'req-2', value: null })
  })
})

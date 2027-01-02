import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const focus = vi.hoisted(() => ({ effect: null as null | (() => void | (() => void)) }))
const store = vi.hoisted(() => ({ loadHosts: vi.fn() }))

vi.mock('expo-router', async () => {
  const { useEffect } = await import('react')
  return {
    useFocusEffect: (effect: () => void | (() => void)) => {
      focus.effect = effect
      useEffect(effect, [effect])
    }
  }
})
vi.mock('../transport/host-store', () => store)
// Why a stand-in: the fingerprint math has its own tests; here only the re-read is under test.
vi.mock('./host-peer-fingerprint', () => ({
  pairedHostsByFingerprint: (hosts: { id: string; name: string }[]) =>
    new Map(hosts.map((host) => [`fp-${host.id}`, { id: host.id, name: host.name }]))
}))

import { usePairedHostsByFingerprint } from './use-paired-hosts'

let shown: Map<string, { id: string; name: string }> | null = null

function Harness(): null {
  shown = usePairedHostsByFingerprint()
  return null
}

describe('usePairedHostsByFingerprint', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    store.loadHosts.mockReset()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  // Why: the owner pairs from the card's Pair and comes back to the same screen (ORCA-1840).
  it('re-reads the paired hosts when its screen regains focus', async () => {
    store.loadHosts.mockResolvedValueOnce([])
    await act(async () => root.render(createElement(Harness)))
    expect(shown?.size).toBe(0)

    store.loadHosts.mockResolvedValueOnce([{ id: 'imac', name: 'iMac' }])
    await act(async () => {
      focus.effect?.()
    })
    expect(store.loadHosts).toHaveBeenCalledTimes(2)
    expect(shown?.get('fp-imac')).toEqual({ id: 'imac', name: 'iMac' })
  })
})

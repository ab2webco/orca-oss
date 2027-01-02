import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Why: lucide's circular ESM re-exports do not load under Vite's runner; icons are not under test.
vi.mock('lucide-react-native', async () => {
  const { createElement: h } = await import('react')
  const Icon = () => h('span')
  return new Proxy(
    {},
    {
      get: (_target, name) => (typeof name === 'string' && name !== 'then' ? Icon : undefined),
      has: (_target, name) => typeof name === 'string' && name !== 'then'
    }
  )
})

// Why a stand-in: react-native-webview ships native source; the scene band is not under test.
vi.mock('react-native-webview', async () => {
  const { createElement: h } = await import('react')
  return { WebView: () => h('div') }
})

import { TeamSheet } from './TeamSheet'
import { button, member, NOW, safeArea, teamWith, texts } from './team-sheet-render-fixtures'

describe("TeamSheet's Inbox", () => {
  let container: HTMLDivElement
  let root: Root
  const onOpenTerminal = vi.fn()
  const onOpenPaired = vi.fn()
  const onPair = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('counts and lists every ask the peek counts, opening a waiting member in its terminal', () => {
    // One open question (ORCA-7, asked for its waiting member) and Nova, who waits with no question.
    const team = teamWith({}, null, {
      agents: [member('tab-3:a', 'ORCA-7 asker', 'waiting'), member('tab-4:b', 'Nova', 'waiting')]
    })
    act(() =>
      root.render(
        <SafeAreaProvider initialMetrics={safeArea}>
          <TeamSheet
            open
            onOpenChange={vi.fn()}
            team={team}
            now={NOW}
            hostName="m1"
            onOpenLink={() => {}}
            onOpenTerminal={onOpenTerminal}
            pairedHosts={new Map()}
            onOpenPaired={onOpenPaired}
            onPair={onPair}
          />
        </SafeAreaProvider>
      )
    )
    const shown = texts()

    expect(shown).toContain('2 need you')
    expect(shown).toContain('For you (2)')
    expect(button('Inbox').textContent).toContain('2')
    expect(shown).toContain('Nova is waiting on you in its terminal')
    act(() => button('Open terminal, Nova').click())
    expect(onOpenTerminal).toHaveBeenCalledWith(expect.objectContaining({ tabId: 'tab-4' }))
  })

  // Why a raw remote agent: the sheet must read the host key game.state sends, as the Team tab does (ORCA-1840).
  const kaiOnImac = member('tab-9:k', 'Kai', 'waiting', {
    remote: { host: 'iMac', peerFingerprint: 'fp-imac' },
    terminalHandle: 'term-kai',
    worktree: { id: 'w::/kai' }
  })

  function showInbox(pairedHosts: Map<string, { id: string; name: string }>): void {
    act(() =>
      root.render(
        <SafeAreaProvider initialMetrics={safeArea}>
          <TeamSheet
            open
            onOpenChange={vi.fn()}
            team={teamWith({}, null, { agents: [kaiOnImac] })}
            now={NOW}
            hostName="m1"
            onOpenLink={() => {}}
            onOpenTerminal={onOpenTerminal}
            pairedHosts={pairedHosts}
            onOpenPaired={onOpenPaired}
            onPair={onPair}
          />
        </SafeAreaProvider>
      )
    )
  }

  it("opens a waiting member's terminal on a paired computer through that computer", () => {
    showInbox(new Map([['fp-imac', { id: 'host-imac', name: 'iMac' }]]))
    expect(texts()).toContain('Kai is waiting on you in its terminal')
    act(() => button('Open terminal, Kai').click())
    expect(onOpenPaired).toHaveBeenCalledWith('host-imac', {
      handle: 'term-kai',
      worktreeId: 'w::/kai'
    })
    expect(onOpenTerminal).not.toHaveBeenCalled()
  })

  it('offers to pair with the computer of a waiting member the phone is not paired with', () => {
    showInbox(new Map())
    expect(texts()).toContain('Its terminal is on iMac')
    expect(document.body.querySelector('[aria-label="Open terminal, Kai"]')).toBeNull()
    act(() => button('Pair, iMac').click())
    expect(onPair).toHaveBeenCalledWith('iMac')
  })
})

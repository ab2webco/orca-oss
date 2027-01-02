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

  beforeEach(() => {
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
            onOpenPaired={vi.fn()}
            onPair={vi.fn()}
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
})

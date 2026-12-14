// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { TeamAgentFacts } from '../../../../shared/team-panel-model-types'
import { AgentHomeHeader } from './agent-home-parts'

const facts = {
  paneKey: 'pane-m',
  name: 'Arthur',
  host: { kind: 'local' }
} as unknown as TeamAgentFacts

let root: Root | null = null
let host: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

describe('AgentHomeHeader', () => {
  // Why: the owner saw "Arthur · ORCA-1700" as one bold heading; the ticket is secondary, as on the row.
  it('names the agent in the heading and shows its ticket apart, muted and in mono', () => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    act(() =>
      root!.render(
        <TooltipProvider>
          <AgentHomeHeader
            role="member"
            facts={facts}
            tone="working"
            characterKey={null}
            title="Arthur"
            ticket="ORCA-1700"
            line="Working"
            lineAsks={false}
            repoId={null}
            actions={null}
          />
        </TooltipProvider>
      )
    )
    expect(host.querySelector('[data-agent-home-name]')?.textContent).toBe('Arthur')
    const ticket = host.querySelector<HTMLElement>('[data-agent-home-ticket]')
    expect(ticket?.textContent).toBe('ORCA-1700')
    expect(ticket?.className).toContain('font-mono')
    expect(ticket?.className).toContain('text-muted-foreground')
    expect(host.querySelector('[data-agent-home-title]')?.textContent).not.toContain('·')
  })
})

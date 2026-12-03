import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { OrchestratorGameState } from '../../../../shared/orchestrator-game-state'
import type { TeamCards } from '../../../../shared/team-panel-member-cards'
import { teamPanelModelOf } from './team-panel-model-of'
import { TeamStaleNotice } from './team-panel-stale-notice'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, string>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => options?.[name] ?? '')
}))
vi.mock('../../../../shared/team-panel-member-cards', () => ({
  teamCardsOf: () => ({ lead: { paneKey: 'lead' }, members: [] }) as unknown as TeamCards
}))

const modelOf = (state: Partial<OrchestratorGameState>) =>
  teamPanelModelOf({
    repoId: 'repo-1',
    projectName: 'orca-oss',
    state: { role: 'lead', agents: [], stopped: null, ...state } as OrchestratorGameState,
    questions: []
  })

// ORCA-708: a slow GitHub or tracker leaves part of the team old while Orca itself still answers.
describe('TeamStaleNotice', () => {
  it('names what the team shows from an earlier read', () => {
    const html = renderToStaticMarkup(<TeamStaleNotice sources={['review', 'workItem']} />)

    expect(html).toContain('role="status"')
    expect(html).toContain(
      'Showing the last known PR and CI, ticket: the source did not answer in time.'
    )
  })

  it('draws nothing while every source answered', () => {
    expect(renderToStaticMarkup(<TeamStaleNotice sources={undefined} />)).toBe('')
    expect(renderToStaticMarkup(<TeamStaleNotice sources={[]} />)).toBe('')
  })

  it('takes the stale sources from game.state into the model, and none from an older host', () => {
    expect(modelOf({ staleSources: ['members'] })?.staleSources).toEqual(['members'])
    expect(modelOf({})).not.toHaveProperty('staleSources')
  })
})

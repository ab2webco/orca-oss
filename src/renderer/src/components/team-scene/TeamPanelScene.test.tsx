// @vitest-environment happy-dom

import { act, useContext } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QUEST_SCENE } from '../../../../../resources/claude-plugins/orca-game/hooks/scenes/quest'
import type { OrchestratorGameSceneExtension } from '../../../../shared/orchestrator-game-scene'
import { orchestratorGameSceneArtFiles } from '../../../../shared/orchestrator-game-scene-native'
import type {
  TeamLeadCard,
  TeamMemberCard,
  TeamPanelGameModel
} from '../../../../shared/team-panel-model-types'
import { TeamPanelScene } from './TeamPanelScene'
import { TeamScenePainterContext } from './team-scene-painter-context'
import { TeamSceneLeadLineContext } from './team-scene-lead-line-context'
import type { TeamScenePainter } from './team-scene-painter'
import { loadTeamSceneArt } from './team-scene-art-load'
import type { TeamSceneArtImage, TeamSceneImageArt } from './team-scene-image-painter'
import { teamSceneQuestArtOf } from './team-scene-quest-art'
import { recordingContext } from './team-scene-recording-context'
import { useTeamSceneArtHostStore } from './team-scene-art-host'
import { useAppStore } from '@/store'
import { hourOf } from '../../../../../resources/claude-plugins/orca-game/hooks/hd-daylight'
import { agentStatusesFrom } from '../../store/slices/agent-statuses-by-pane-key'

vi.mock('./team-scene-art-load', () => ({ loadTeamSceneArt: vi.fn() }))
const read = vi.hoisted(() => ({ target: null as unknown }))
vi.mock('../team-panel/use-team-panel-model', async (load) => ({
  ...(await load<object>()),
  useTeamReadTarget: () => read.target
}))
vi.mock('../../../../../resources/claude-plugins/orca-game/hooks/hd-daylight', async (load) => {
  const real = await load<{ hourOf: typeof hourOf }>()
  return { ...real, hourOf: vi.fn(real.hourOf) }
})

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const lead: TeamLeadCard = {
  paneKey: 'pane-lead',
  terminalHandle: null,
  worktreeId: null,
  host: { kind: 'local' },
  name: 'Lead',
  agentType: 'claude',
  status: 'working',
  condition: 'working',
  since: null,
  liveAction: { kind: 'question', text: 'Merge #923?', options: [] },
  model: null,
  account: null,
  characterKey: null,
  branch: null,
  ownerAsk: null
}
const model = (scene: TeamPanelGameModel['scene']): TeamPanelGameModel => ({
  kind: 'team',
  todo: [],
  repoId: 'repo-1',
  projectName: 'orca-oss',
  lead,
  advisor: null,
  members: [],
  metrics: { kind: 'loading' },
  xp: null,
  arcade: null,
  stopped: null,
  actions: [],
  scene,
  inbox: { kind: 'loading' },
  prs: null,
  queue: null,
  machines: null
})
// A plugin scene with no native art: it can only draw in Pixel.
const plain = {
  id: 'acme.pack/night',
  pluginId: 'acme.pack',
  definition: { ...QUEST_SCENE, id: 'acme.pack/night' }
} as unknown as OrchestratorGameSceneExtension

// A scene file with a native block, read from the lead's host.
const carrying = {
  id: 'file:mine.json',
  pluginId: 'file',
  definition: {
    ...QUEST_SCENE,
    id: 'file:mine.json',
    native: { figures: teamSceneQuestArtOf('figures') }
  }
} as unknown as OrchestratorGameSceneExtension
const decoded = (style: 'figures' | 'office'): TeamSceneImageArt => {
  const art = teamSceneQuestArtOf(style)
  const image = { width: 128, height: 128 } as unknown as TeamSceneArtImage
  return {
    style: art,
    images: new Map(orchestratorGameSceneArtFiles({ figures: art }).map((src) => [src, image]))
  }
}

let root: Root
let host: HTMLDivElement
const canvasHeight = (): string | undefined => host.querySelector('canvas')?.style.height
const shownStyle = (): string | null | undefined =>
  host.querySelector('[data-team-scene]')?.getAttribute('data-team-scene')
const artOf = (): string | null =>
  host.querySelector('[data-team-scene]')?.getAttribute('data-team-scene-art') ?? null
const stageHeight = (): string | undefined =>
  host.querySelector<HTMLElement>('[data-team-scene] > *')?.style.height

beforeEach(() => {
  // Why: reduced motion paints once, so the bubble is laid out with no frame loop to drive.
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches: true,
        media: query,
        addEventListener() {},
        removeEventListener() {}
      }) as unknown as MediaQueryList
  )
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(360)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(120)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(30)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => recordingContext().g)
  useTeamSceneArtHostStore.setState({
    host: { target: { kind: 'local' }, caller: { worktreeId: 'wt1', terminalHandle: 'h1' } }
  })
  vi.mocked(loadTeamSceneArt).mockClear()
  vi.mocked(loadTeamSceneArt).mockImplementation((style) =>
    Promise.resolve(decoded(style === teamSceneQuestArtOf('office') ? 'office' : 'figures'))
  )
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

describe('TeamPanelScene', () => {
  // Why (ORCA-1129): game.state names only the tool, so the bubble read "AskUserQuestion".
  it("says the lead's question in its bubble, never the question tool's name", async () => {
    const asking = {
      ...model({ id: 'quest', extensions: [] }),
      lead: {
        ...lead,
        liveAction: { kind: 'tool' as const, tool: 'AskUserQuestion', detail: null }
      }
    }
    useAppStore.setState({
      agentStatusByPaneKey: agentStatusesFrom({
        'pane-lead': {
          state: 'waiting',
          prompt: 'Ship it',
          updatedAt: 1,
          stateStartedAt: 1,
          paneKey: 'pane-lead',
          stateHistory: [],
          toolName: 'AskUserQuestion',
          interactivePrompt: JSON.stringify({
            questions: [{ question: 'Merge #923 now?', options: [{ label: 'Now' }] }]
          })
        }
      })
    })
    await act(async () => root.render(<TeamPanelScene model={asking} style="pixel" />))

    const bubble = host.querySelector<HTMLElement>('[data-scene-bubble="lead"]')
    expect(bubble?.textContent).toBe('Waiting for you\nMerge #923 now?')
    expect(bubble?.innerHTML).toContain('whitespace-pre-line')

    act(() => useAppStore.setState({ agentStatusByPaneKey: agentStatusesFrom({}) }))
    expect(host.querySelector('[data-scene-bubble="lead"]')?.textContent).toBe('Waiting for you')
  })

  // ORCA-1139 lead review: a lead's bubble with no spot left its line nowhere.
  it("hands the lead's line to what it wraps while its bubble has no room, and nothing once it fits", async () => {
    let seen: string | null = null
    function Probe(): null {
      seen = useContext(TeamSceneLeadLineContext)
      return null
    }
    const asking = (text: string) => ({
      ...model({ id: 'quest', extensions: [] }),
      lead: { ...lead, liveAction: { kind: 'question' as const, text, options: [] } }
    })
    const show = async (text: string) => {
      await act(async () =>
        root.render(
          <TeamPanelScene model={asking(text)} style="pixel">
            <Probe />
          </TeamPanelScene>
        )
      )
      return host.querySelector<HTMLElement>('[data-scene-bubble="lead"]')!
    }

    const fits = await show('Merge #923?')
    expect(fits.style.visibility).toBe('visible')
    expect(seen).toBeNull()

    // Taller than the room over the lead's head on Pixel's 126 px stage: no spot keeps it inside.
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(130)
    const crowded = await show('Merge #924 once the Windows check is green?')
    expect(crowded.style.visibility).toBe('hidden')
    expect(seen).toBe(crowded.textContent)
    expect(seen).toContain('Merge #924 once the Windows check is green?')
  })

  it('hands its painter to what it wraps, so card faces match the scene', async () => {
    let seen: TeamScenePainter | null = null
    function Probe(): null {
      seen = useContext(TeamScenePainterContext)
      return null
    }
    await act(async () =>
      root.render(
        <TeamPanelScene model={model({ id: 'quest', extensions: [] })} style="pixel">
          <Probe />
        </TeamPanelScene>
      )
    )
    expect(seen).not.toBeNull()
    expect(typeof seen!.portrait).toBe('function')
  })

  it('draws Quest in its art for the style asked for', async () => {
    await act(async () =>
      root.render(<TeamPanelScene model={model({ id: 'quest', extensions: [] })} style="figures" />)
    )
    expect(loadTeamSceneArt).toHaveBeenLastCalledWith(
      teamSceneQuestArtOf('figures'),
      expect.any(Function)
    )
    expect(canvasHeight()).toBe('176px')
    expect(shownStyle()).toBe('figures')
    await act(async () =>
      root.render(<TeamPanelScene model={model({ id: 'quest', extensions: [] })} style="office" />)
    )
    expect(loadTeamSceneArt).toHaveBeenLastCalledWith(
      teamSceneQuestArtOf('office'),
      expect.any(Function)
    )
    expect(canvasHeight()).toBe('176px')
    expect(shownStyle()).toBe('office')
  })

  it('draws Figures in 2D when the diorama gets no WebGL, as with hardware acceleration off', async () => {
    await act(async () =>
      root.render(
        <TeamPanelScene model={model({ id: 'quest', extensions: [] })} style="figures" diorama />
      )
    )
    expect(
      host.querySelector('[data-team-scene-webgl]')?.getAttribute('data-team-scene-webgl')
    ).toBe('off')
    expect(host.querySelector('[data-team-scene-diorama]')).toBeNull()
    expect(canvasHeight()).toBe('176px')
    expect(shownStyle()).toBe('figures')
  })

  it('draws the 2D Office when the 3D Office gets no WebGL, as with hardware acceleration off', async () => {
    await act(async () =>
      root.render(<TeamPanelScene model={model({ id: 'quest', extensions: [] })} style="office" />)
    )
    expect(
      host.querySelector('[data-team-scene-webgl]')?.getAttribute('data-team-scene-webgl')
    ).toBe('off')
    expect(host.querySelector('[data-team-scene-office3d]')).toBeNull()
    expect(shownStyle()).toBe('office')
  })

  it('holds the stage at its height while the art decodes, so the panel does not jump', async () => {
    let finish = (_art: TeamSceneImageArt): void => {}
    vi.mocked(loadTeamSceneArt).mockReturnValue(new Promise((resolve) => (finish = resolve)))
    act(() =>
      root.render(<TeamPanelScene model={model({ id: 'quest', extensions: [] })} style="figures" />)
    )
    expect(host.querySelector('canvas')).toBeNull()
    expect(stageHeight()).toBe('176px')
    await act(async () => finish(decoded('figures')))
    expect(canvasHeight()).toBe('176px')
  })

  it('falls to Pixel when the art fails to load, and says so', async () => {
    vi.mocked(loadTeamSceneArt).mockRejectedValue(new Error('broken'))
    await act(async () =>
      root.render(<TeamPanelScene model={model({ id: 'quest', extensions: [] })} style="office" />)
    )
    expect(canvasHeight()).toBe('126px')
    expect(shownStyle()).toBe('pixel')
  })

  // ORCA-1296: Figures and Office are Orca's art; a scene file's own block themes nothing there.
  it("draws a scene file that carries its own art with Orca's Figures", async () => {
    await act(async () =>
      root.render(
        <TeamPanelScene
          model={model({ id: carrying.id, extensions: [carrying] })}
          style="figures"
        />
      )
    )
    expect(shownStyle()).toBe('figures')
    expect(artOf()).toBe('bundled')
    expect(loadTeamSceneArt).toHaveBeenLastCalledWith(
      teamSceneQuestArtOf('figures'),
      expect.any(Function)
    )
  })

  it("draws a scene with no art of its own for Office in Orca's office", async () => {
    await act(async () =>
      root.render(
        <TeamPanelScene model={model({ id: plain.id, extensions: [plain] })} style="office" />
      )
    )
    expect(shownStyle()).toBe('office')
    expect(artOf()).toBe('bundled')
  })

  it("draws a scene with no Figures art in Orca's Figures, not in Pixel", async () => {
    await act(async () =>
      root.render(
        <TeamPanelScene model={model({ id: plain.id, extensions: [plain] })} style="figures" />
      )
    )
    expect(shownStyle()).toBe('figures')
    expect(artOf()).toBe('bundled')
  })

  it('draws Quest exported as a scene file with its bundled art', async () => {
    const id = 'file:.orca/scenes/quest.json'
    const file = { ...plain, id, pluginId: 'file' } as OrchestratorGameSceneExtension
    await act(async () =>
      root.render(<TeamPanelScene model={model({ id, extensions: [file] })} style="figures" />)
    )
    expect(shownStyle()).toBe('figures')
    expect(artOf()).toBe('bundled')
  })

  it('draws Pixel when asked, and the lead line from the model', () => {
    act(() =>
      root.render(<TeamPanelScene model={model({ id: null, extensions: [] })} style="pixel" />)
    )
    expect(canvasHeight()).toBe('126px')
    expect(host.querySelector('[data-scene-bubble="lead"]')?.textContent).toContain('Merge #923?')
  })

  // ORCA-660: metrics are lead-only and were not ready, so Pixel's sky read the machine's clock.
  it("lights Pixel on the project's zone while the metrics still load", () => {
    vi.mocked(hourOf).mockClear()
    const zoned = model({ id: 'quest', extensions: [], timezone: 'Asia/Tokyo' })
    act(() => root.render(<TeamPanelScene model={zoned} style="pixel" />))
    expect(vi.mocked(hourOf).mock.calls.map(([, zone]) => zone)).toEqual(['Asia/Tokyo'])
  })

  it('draws the building in Office only when the team spans more than one machine, never in Figures', async () => {
    const member = (paneKey: string, host: TeamLeadCard['host']) =>
      ({
        ...lead,
        paneKey,
        host,
        name: paneKey,
        ticket: null,
        flowPhase: 'code',
        summary: null,
        pr: null,
        needsYou: false,
        limitResetsAt: null,
        found: false
      }) as unknown as TeamPanelGameModel['members'][number]
    const spread = (hosts: TeamLeadCard['host'][]) => ({
      ...model({ id: 'quest', extensions: [] }),
      members: hosts.map((h, i) => member(`m${i}`, h))
    })
    const imac = { kind: 'remote' as const, name: 'imac', environmentId: 'e1', reachable: true }
    const building = () => host.querySelector('[data-team-building]')
    await act(async () =>
      root.render(<TeamPanelScene model={spread([{ kind: 'local' }, imac])} style="office" />)
    )
    expect(building()).not.toBeNull()
    await act(async () =>
      root.render(<TeamPanelScene model={spread([{ kind: 'local' }, imac])} style="figures" />)
    )
    expect(building()).toBeNull()
    await act(async () =>
      root.render(
        <TeamPanelScene model={spread([{ kind: 'local' }, { kind: 'local' }])} style="office" />
      )
    )
    expect(building()).toBeNull()
  })

  // ORCA-1833 (review C2): a paired host publishes its own machine as local, as Home names it.
  it('names the local floor after the paired host the team was read from, as Home does', async () => {
    useAppStore.setState({ runtimeEnvironments: [{ id: 'env-m1', name: 'm1 box' }] as never })
    read.target = { kind: 'environment', environmentId: 'env-m1' }
    const imac = { kind: 'remote' as const, name: 'imac', environmentId: 'e1', reachable: true }
    const members = [{ kind: 'local' as const }, imac].map((h, i) => ({
      ...lead,
      paneKey: `m${i}`,
      host: h,
      name: `m${i}`
    })) as unknown as TeamPanelGameModel['members']
    try {
      await act(async () =>
        root.render(
          <TeamPanelScene
            model={{ ...model({ id: 'quest', extensions: [] }), members }}
            style="office"
          />
        )
      )
      const plates = [...host.querySelectorAll('[data-team-floor-plate]')].map((p) => p.textContent)
      expect(plates).toEqual(['imac', 'm1 box'])
      const zoom = [...host.querySelectorAll('[data-team-building] nav button')].map(
        (b) => b.textContent
      )
      expect(zoom).toContain('m1 box')
    } finally {
      read.target = null
    }
  })

  // ORCA-1296: Pixel lays a team on several machines out a floor per machine, not stacked seats.
  it('draws Pixel as a floor per machine too, and one machine as its single stage', async () => {
    const member = (paneKey: string, h: TeamLeadCard['host']) =>
      ({ ...model({ id: 'quest', extensions: [] }).lead, paneKey, host: h, name: paneKey }) as never
    const spread = (hosts: TeamLeadCard['host'][]) => ({
      ...model({ id: 'quest', extensions: [] }),
      members: hosts.map((h, i) => member(`m${i}`, h))
    })
    const imac = { kind: 'remote' as const, name: 'imac', environmentId: 'e1', reachable: true }
    const building = () => host.querySelector('[data-team-building]')
    await act(async () =>
      root.render(<TeamPanelScene model={spread([{ kind: 'local' }, imac])} style="pixel" />)
    )
    expect(building()).not.toBeNull()
    await act(async () =>
      root.render(
        <TeamPanelScene model={spread([{ kind: 'local' }, { kind: 'local' }])} style="pixel" />
      )
    )
    expect(building()).toBeNull()
  })

  // ORCA-1251: each floor was a 112 px strip of its art, so its skyline, kanban and top were cut.
  it.each([
    ['office', 176],
    ['pixel', 126]
  ] as const)(
    'draws every %s floor at its full art height with 1, 2, 4 and 6 machines',
    async (style, art) => {
      const member = (paneKey: string, h: TeamLeadCard['host']) =>
        ({
          ...model({ id: 'quest', extensions: [] }).lead,
          paneKey,
          host: h,
          name: paneKey
        }) as never
      const machines = (n: number): TeamLeadCard['host'][] => [
        { kind: 'local' },
        ...Array.from({ length: n - 1 }, (_, i) => ({
          kind: 'remote' as const,
          name: `host-${i}`,
          environmentId: `e${i}`,
          reachable: true
        }))
      ]
      for (const n of [1, 2, 4, 6]) {
        const team = {
          ...model({ id: 'quest', extensions: [] }),
          members: machines(n).map((h, i) => member(`m${i}`, h))
        }
        await act(async () => root.render(<TeamPanelScene model={team} style={style} />))
        const canvases = [...host.querySelectorAll<HTMLCanvasElement>('canvas[role="img"]')]
        expect(canvases, `${n} machines`).toHaveLength(n)
        for (const canvas of canvases) {
          expect(canvas.style.height, `${n} machines`).toBe(`${art}px`)
          expect(canvas.style.clipPath, `${n} machines: no rows cut`).toBe('')
        }
        const floors = [...host.querySelectorAll<HTMLElement>('[data-team-floor]')]
        expect(floors).toHaveLength(n > 1 ? n : 0)
        for (const floor of floors) {
          // The floor is as tall as its art, so the one above starts where this art ends.
          expect(floor.style.height, `${n} machines`).toBe(`${art}px`)
          const view = floor.querySelector<HTMLElement>('[data-team-floor-view]')!
          expect(
            Number.parseFloat(view.style.marginTop || '0'),
            'lifted under the floor above'
          ).toBe(0)
        }
        const scroller = host.querySelector<HTMLElement>('[data-team-floors-scroll]')
        if (scroller) {
          // At rest the building shows whole floors, never a part of one.
          expect(Number.parseFloat(scroller.style.maxHeight) % art).toBe(0)
        }
      }
    }
  )

  // ORCA-1199: reopened on its last team, the fresh read walked members in from the edge, untagged.
  it('seats a member a reopened panel learns of, tagged over its alert, instead of walking it in', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: false,
          media: query,
          addEventListener() {},
          removeEventListener() {}
        }) as unknown as MediaQueryList
    )
    let pending: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => pending.push(cb))
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    const last = model({ id: 'quest', extensions: [] })
    const asker: TeamMemberCard = {
      ...lead,
      paneKey: 'pane-14',
      name: 'Merlin',
      liveAction: null,
      characterKey: null,
      ticket: null,
      flowPhase: null,
      summary: null,
      pr: null,
      needsYou: true,
      limitResetsAt: null,
      found: false
    }
    await act(async () => root.render(<TeamPanelScene model={last} style="pixel" unconfirmed />))
    await act(async () =>
      root.render(<TeamPanelScene model={{ ...last, members: [asker] }} style="pixel" />)
    )
    const due = pending
    pending = []
    act(() => due.forEach((cb) => cb(16)))

    expect(host.querySelector('[data-scene-speaker]')?.textContent).toBe('Merlin')
  })
})

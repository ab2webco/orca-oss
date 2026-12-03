// @vitest-environment happy-dom

import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { DashboardCard } from '../../../../shared/dashboard-snapshot'
import { deriveAgentMapLayout, type AgentMapLayout } from './agent-map-layout'
import { AgentMapScene } from './AgentMapScene'

const NOW = 2_000_000_000
/** Label scales the pop-out fits at: 1 at 1440, ~1.2 at 768, ~2.8 at 320, and 1/MIN_ZOOM past each. */
const FITTED_SCALES = [1, 1.2, 1.43, 2.3, 2.8, 4] as const
/** Up to this scale a stacked lineage still has room for every name above its ring. */
const STACK_NAME_ROOM_SCALE = 1.43

function card(overrides: Partial<DashboardCard>): DashboardCard {
  return {
    paneKey: 'pane-1',
    ptyId: 'pty-1',
    agentType: 'codex',
    bucket: 'working',
    dotState: 'working',
    task: 'Build map',
    repoId: 'repo-1',
    worktreeId: 'worktree-1',
    tabId: 'tab-1',
    leafId: 'leaf-1',
    repoName: 'orca-e2e-repo-1764800000000',
    worktreeName: 'Agent map',
    startedAt: NOW - 10 * 60_000,
    finishedAt: null,
    stateChangedAt: NOW - 1_000,
    unseen: false,
    ...overrides
  }
}

function project(repoId: string, parentPaneKey?: string): DashboardCard {
  return card({
    paneKey: repoId,
    repoId,
    repoName: `${repoId}-checkout-with-a-long-name`,
    worktreeId: `${repoId}-worktree`,
    parentPaneKey
  })
}

const LAYOUTS: Record<string, AgentMapLayout> = {
  'one cluster': deriveAgentMapLayout(
    [
      card({ paneKey: 'a' }),
      card({ paneKey: 'b', worktreeId: 'worktree-2' }),
      card({ paneKey: 'c', worktreeId: 'worktree-3' })
    ],
    NOW
  ),
  'a row of clusters': deriveAgentMapLayout(
    [project('repo-a'), project('repo-b'), project('repo-c')],
    NOW
  ),
  'stacked lineage clusters': deriveAgentMapLayout(
    [
      project('repo-root'),
      project('repo-child', 'repo-root'),
      project('repo-grandchild', 'repo-child'),
      project('repo-unrelated')
    ],
    NOW
  ),
  'a branching lineage': deriveAgentMapLayout(
    [
      project('repo-root'),
      project('repo-left', 'repo-root'),
      project('repo-right', 'repo-root'),
      project('repo-far', 'repo-right')
    ],
    NOW
  )
}

const STACKED = new Set(['stacked lineage clusters', 'a branching lineage'])

type Box = { id: string; left: number; right: number; top: number; bottom: number }

/** Each drawn project name's frame in world units, read from what the scene renders. */
function renderedNameBoxes(layout: AgentMapLayout, labelScale: number): Box[] {
  const { container } = render(
    <svg>
      <AgentMapScene
        layout={layout}
        zoom={1}
        labelScale={labelScale}
        mapScale={1 / labelScale}
        heldProjectId={null}
        heldWorktreeId={null}
        selectedPaneKey={null}
        allowAggregation
        showOrchestrationLinks
        recentFlareStatuses={new Map()}
        nodeRefs={{ current: new Map() }}
        onSelectAgent={vi.fn()}
        onAgentKeyDown={vi.fn()}
      />
    </svg>
  )
  return [...container.querySelectorAll('[data-agent-map-project-id]')].flatMap((group) => {
    const frame = group.querySelector('.agent-map-project-label-frame')
    if (!frame) {
      return []
    }
    const match = /translate\(([-\d.e]+) ([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(
      frame.parentElement!.getAttribute('transform') ?? ''
    )!
    const [tx, ty, scale] = match.slice(1).map(Number)
    const attr = (name: string): number => Number(frame.getAttribute(name))
    const left = tx + attr('x') * scale
    const top = ty + attr('y') * scale
    return [
      {
        id: group.getAttribute('data-agent-map-project-id')!,
        left,
        right: left + attr('width') * scale,
        top,
        bottom: top + attr('height') * scale
      }
    ]
  })
}

/** Rings a name frame touches: a box crossing a ring's outline, or inside another ring. */
function ringsTouched(layout: AgentMapLayout, box: Box): string[] {
  return layout.projects
    .filter((ring) => {
      const nearestX = Math.max(box.left, Math.min(ring.x, box.right))
      const nearestY = Math.max(box.top, Math.min(ring.y, box.bottom))
      return Math.hypot(nearestX - ring.x, nearestY - ring.y) <= ring.radius
    })
    .map((ring) => ring.id)
}

describe('Agent Map project names stay clear of every ring (ORCA-1137)', () => {
  for (const [name, layout] of Object.entries(LAYOUTS)) {
    it.each(FITTED_SCALES)(`${name} at label scale %s`, (labelScale) => {
      const boxes = renderedNameBoxes(layout, labelScale)
      const crossings = boxes.flatMap((box) =>
        ringsTouched(layout, box).map((ring) => `${box.id} name touches ${ring}`)
      )
      for (const [index, box] of boxes.entries()) {
        for (const other of boxes.slice(index + 1)) {
          if (
            box.left < other.right &&
            other.left < box.right &&
            box.top < other.bottom &&
            other.top < box.bottom
          ) {
            crossings.push(`${box.id} name overlaps ${other.id} name`)
          }
        }
      }
      expect(crossings).toEqual([])
      if (!STACKED.has(name) || labelScale <= STACK_NAME_ROOM_SCALE) {
        // Why: a fix that hides names would pass the hit-test vacuously.
        expect(boxes.map((box) => box.id).sort()).toEqual(
          layout.projects.map((ring) => ring.id).sort()
        )
        for (const box of boxes) {
          const ring = layout.projects.find((candidate) => candidate.id === box.id)!
          expect(box.bottom, `${box.id} name sits above its ring`).toBeLessThan(
            ring.y - ring.radius
          )
        }
      }
    })
  }
})

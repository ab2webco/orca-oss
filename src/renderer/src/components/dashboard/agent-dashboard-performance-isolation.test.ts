import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const rendererRoot = join(__dirname, '../..')

function source(relativePath: string): string {
  return readFileSync(join(rendererRoot, relativePath), 'utf8')
}

describe('agent dashboard performance isolation', () => {
  it('keeps all dashboard feature modules out of the disabled app and sidebar path', () => {
    const backgroundServices = source('app-shell/AppBackgroundServices.tsx')
    const sidebar = source('components/sidebar/index.tsx')
    const more = source('components/team-sidebar/TeamSidebarRailMore.tsx')

    expect(backgroundServices).not.toMatch(/from ['"].*DashboardPopoutBridge['"]/)
    expect(backgroundServices).toContain("import('../components/dashboard/DashboardPopoutBridge')")
    expect(sidebar).not.toMatch(/from ['"].*AgentDashboard(?:Drawer|SidebarHost)['"]/)
    expect(sidebar).toContain("import('./AgentDashboardSidebarHost')")
    expect(more).not.toContain('useAgentBucketCounts')
    expect(more).not.toContain('shared/dashboard-snapshot')
    expect(more).toContain("import('@/components/sidebar/AgentDashboardSidebarEntry')")
  })

  it('keeps map computation out of the main-renderer drawer', () => {
    const board = source('components/dashboard-popout/AgentKanbanBoard.tsx')
    const drawer = source('components/dashboard/AgentDashboardDrawer.tsx')
    const toolbar = source('components/dashboard-popout/AgentDashboardToolbar.tsx')

    expect(board).toContain("import('./AgentDashboardMapView')")
    expect(board).not.toMatch(/from ['"].\/(?:AgentMap|useAgentMap|agent-map-)/)
    expect(toolbar).not.toMatch(/from ['"].\/(?:AgentMap|useAgentMap|agent-map-)/)
    // The guard is about the map, not which of the other views opens: the
    // drawer must never mount the map in the main renderer (ORCA-234).
    expect(drawer).not.toContain('initialView="map"')
    expect(drawer).toContain("openPopout?.('map')")
    expect(drawer).toContain('onOpenMap={handleOpenMap}')
  })
})

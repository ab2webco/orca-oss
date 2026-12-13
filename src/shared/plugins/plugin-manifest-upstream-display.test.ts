import { describe, expect, it } from 'vitest'
import { pluginManifestSchema as upstreamPluginManifestSchema } from './manifest/plugin-manifest'
import { pluginManifestSchema } from './plugin-manifest'
import { upstreamPluginManifestForDisplay } from './plugin-manifest-upstream-display'

function ours(overrides: Record<string, unknown> = {}) {
  return pluginManifestSchema.parse({
    manifestVersion: 1,
    id: 'worklog',
    publisher: 'acme',
    name: 'Worklog',
    version: '1.2.0',
    description: 'Logs work.',
    engines: { orca: '>=1.0.0' },
    pluginApi: 1,
    main: 'dist/main.js',
    contributes: {
      // Upstream has no settings-surface panel, so this one entry is left out.
      panels: [{ id: 'board', title: 'Board', entry: 'panel/index.html', surface: 'settings' }],
      commands: [{ id: 'worklog.open', title: 'Open worklog' }],
      events: [{ on: 'worktree.created' }]
    },
    capabilities: [
      { kind: 'storage' },
      { kind: 'secrets' },
      { kind: 'workspace:read' },
      { kind: 'events:subscribe' },
      { kind: 'process:spawn' }
    ],
    ...overrides
  })
}

describe('upstreamPluginManifestForDisplay', () => {
  it("keeps the plugin's identity and every contribution upstream can show", () => {
    const shown = upstreamPluginManifestForDisplay(ours())
    expect(upstreamPluginManifestSchema.safeParse(shown).success).toBe(true)
    expect(shown).toMatchObject({
      manifestVersion: 1,
      id: 'worklog',
      publisher: 'acme',
      name: 'Worklog',
      version: '1.2.0',
      description: 'Logs work.',
      main: 'dist/main.js'
    })
    expect(shown.contributes.commands).toEqual([{ id: 'worklog.open', title: 'Open worklog' }])
    expect(shown.contributes.panels).toEqual([])
  })

  it("names our storage and secrets grants upstream's way and leaves out kinds it lacks", () => {
    expect(upstreamPluginManifestForDisplay(ours()).capabilities).toEqual([
      { kind: 'storage:own' },
      { kind: 'secrets:own' },
      { kind: 'workspace:read' }
    ])
  })

  it('leaves out our own contribution families, which upstream has no form for', () => {
    const shown = upstreamPluginManifestForDisplay(ours()) as unknown as {
      contributes: Record<string, unknown>
    }
    expect(shown.contributes).not.toHaveProperty('agents')
    expect(shown.contributes).not.toHaveProperty('automations')
    expect(shown.contributes).not.toHaveProperty('gameScenes')
  })

  it('falls back to the bare identity when the kept entries fail together', () => {
    // Why built after parsing: our schema refuses the duplicate too, but a stored manifest is data.
    const base = ours()
    const duplicated = {
      ...base,
      contributes: {
        ...base.contributes,
        commands: [
          { id: 'worklog.open', title: 'Open worklog' },
          { id: 'worklog.open', title: 'Open worklog again' }
        ]
      }
    }
    const shown = upstreamPluginManifestForDisplay(duplicated)
    expect(shown.id).toBe('worklog')
    expect(shown.contributes.commands).toEqual([])
    expect(shown.capabilities).toEqual([])
  })
})

import type { z } from 'zod'
import { pluginCapabilitySchema } from './capabilities/plugin-capabilities'
import {
  pluginContributesFields,
  pluginReservedContributesFields
} from './contributions/plugin-contribution-points'
import {
  pluginManifestSchema as upstreamPluginManifestSchema,
  type PluginManifest as UpstreamPluginManifest
} from './manifest/plugin-manifest'
import type { PluginManifest } from './plugin-manifest'

const upstreamContributesFields: Record<string, z.ZodType> = {
  ...pluginContributesFields,
  ...pluginReservedContributesFields
}

/** Our kinds that upstream names differently for the same grant; scopes such as hosts are ours. */
const UPSTREAM_CAPABILITY_KIND: Partial<Record<string, string>> = {
  storage: 'storage:own',
  secrets: 'secrets:own'
}

/** The entries of one contribution list that upstream's own schema for that list accepts. */
function upstreamEntries(field: z.ZodType, entries: unknown): unknown[] {
  if (!Array.isArray(entries)) {
    return []
  }
  return entries.filter((entry) => field.safeParse([entry]).success)
}

/**
 * Our manifest as upstream's typed screens read it, for display only. Each contribution and
 * capability upstream's schema accepts is kept, capabilities by kind alone; ours that upstream has
 * no form for (agents, automations, game scenes, our settings or event names) are left out.
 * Plugins never see this.
 */
export function upstreamPluginManifestForDisplay(manifest: PluginManifest): UpstreamPluginManifest {
  const { contributes, capabilities, ...identity } = manifest
  const keptContributes: Record<string, unknown[]> = {}
  for (const [key, entries] of Object.entries(contributes)) {
    const field = upstreamContributesFields[key]
    if (field) {
      keptContributes[key] = upstreamEntries(field, entries)
    }
  }
  const keptCapabilities = capabilities
    .map((capability) => ({ kind: UPSTREAM_CAPABILITY_KIND[capability.kind] ?? capability.kind }))
    .filter((capability) => pluginCapabilitySchema.safeParse(capability).success)
  const full = upstreamPluginManifestSchema.safeParse({
    ...identity,
    contributes: keptContributes,
    capabilities: keptCapabilities
  })
  if (full.success) {
    return full.data
  }
  // Why a bare fallback: entries can pass alone yet fail together (a duplicate id, a cross-check).
  return upstreamPluginManifestSchema.parse({ ...identity, contributes: {}, capabilities: [] })
}

import type { EngineInterface } from 'claude-code'

import { cacheEnvOf, type CacheEnv } from './steward-cache'

// The login and prompt-cache TTL a session runs with, read from its environment (ORCA-1350).

// Why one call per name: the engine lists the variables a module reads from these literals.
export async function stewardCacheEnvOf($: EngineInterface): Promise<CacheEnv> {
  const read = (value: Promise<string | undefined | null>) =>
    value.then((one) => one ?? undefined).catch(() => undefined)
  const [key, bedrock, vertex, betasOff, ttl, force5m, enable1h] = await Promise.all([
    read($.env.get('ANTHROPIC_API_KEY')),
    read($.env.get('CLAUDE_CODE_USE_BEDROCK')),
    read($.env.get('CLAUDE_CODE_USE_VERTEX')),
    read($.env.get('CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS')),
    read($.env.get('CLAUDE_CODE_PROMPT_CACHE_TTL')),
    read($.env.get('FORCE_PROMPT_CACHING_5M')),
    read($.env.get('ENABLE_PROMPT_CACHING_1H'))
  ])
  return cacheEnvOf({
    ANTHROPIC_API_KEY: key,
    CLAUDE_CODE_USE_BEDROCK: bedrock,
    CLAUDE_CODE_USE_VERTEX: vertex,
    CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS: betasOff,
    CLAUDE_CODE_PROMPT_CACHE_TTL: ttl,
    FORCE_PROMPT_CACHING_5M: force5m,
    ENABLE_PROMPT_CACHING_1H: enable1h
  })
}

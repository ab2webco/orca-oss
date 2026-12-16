import { modelPriceOf, type CacheTtl } from './steward-cache'

// What staying and compacting cost a session's prompt cache (ORCA-1768), the facts Haiku weighs.
// Pure, so specs pin the arithmetic; the prices are steward-cache's, in USD per million tokens.

/** A compaction's own size before this session has made one; its last one replaces it. */
export const SUMMARY_TOKENS_DEFAULT = 15_000
// Why: the summary request's own output, up to Claude Code's 20k cap; most land well under it.
const SUMMARY_OUTPUT = 8_000

export type ContextCost = {
  /** The next request without compacting: a cache read when warm, a rewrite of it all when cold. */
  stayNextUsd: number
  /** Every request after that without compacting: a read of the whole prefix. */
  stayLaterUsd: number
  /** Compacting now, the summary request and the next request's write of the new prefix. */
  compactNowUsd: number
  /** Every request after compacting: a read of the summary. */
  compactLaterUsd: number
  /** Later requests after which compacting has paid for itself; 0 when it is cheaper at once. */
  breakEvenRequests: number | null
}

const usd = (tokens: number, perMillion: number): number => (tokens / 1_000_000) * perMillion

export function contextCostOf(input: {
  model: string
  tokens: number
  warm: boolean
  ttl: CacheTtl
  /** The compaction's own size: its summary and the messages it keeps. */
  summaryTokens: number
  /** The system prompt, tools and memory, which every request sends and a compaction keeps. */
  fixedTokens?: number
}): ContextCost | null {
  const price = modelPriceOf(input.model, input.tokens)
  if (price === null) {
    return null
  }
  const write = input.ttl === '1h' ? price.write1h : price.write5m
  // Why: an uncached input token costs the 5m write price over its 1.25 multiplier.
  const uncached = price.write5m / 1.25
  const fixed = Math.min(input.fixedTokens ?? 0, input.tokens)
  const summary = Math.min(input.summaryTokens, input.tokens - fixed)
  const stayNextUsd = usd(input.tokens, input.warm ? price.read : write)
  const stayLaterUsd = usd(input.tokens, price.read)
  // Why the prefix apart: it heads the cache, so a warm compaction leaves it cached; a cold one
  // writes it again with the summary.
  const compactNowUsd =
    usd(input.tokens, input.warm ? price.read : uncached) +
    usd(SUMMARY_OUTPUT, price.output) +
    usd(summary, write) +
    usd(fixed, input.warm ? price.read : write)
  const compactLaterUsd = usd(fixed + summary, price.read)
  const extra = compactNowUsd - stayNextUsd
  const saving = stayLaterUsd - compactLaterUsd
  const breakEvenRequests = extra <= 0 ? 0 : saving > 0 ? Math.ceil(extra / saving - 1e-9) : null
  return { stayNextUsd, stayLaterUsd, compactNowUsd, compactLaterUsd, breakEvenRequests }
}

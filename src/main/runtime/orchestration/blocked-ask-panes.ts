import { isEquivalentPaneKey } from './db'

type BlockedAsk = { handle: string; paneKey: string | undefined; questionId: string }

// Why a live set, not question_threads: a pending question outlives an ask that timed out,
// and only an ask still waiting keeps the agent from reading its input (ORCA-1541).
const blockedAsksByRuntime = new WeakMap<object, Set<BlockedAsk>>()

/** Marks `handle`'s pane as blocked in an ask for `questionId`; call the result when the ask returns. */
export function holdBlockedAsk(runtime: object, ask: BlockedAsk): () => void {
  let asks = blockedAsksByRuntime.get(runtime)
  if (!asks) {
    asks = new Set()
    blockedAsksByRuntime.set(runtime, asks)
  }
  const entry = { ...ask }
  asks.add(entry)
  return () => {
    asks.delete(entry)
  }
}

/** The question an ask from `handle` is still waiting on, if any; the pane key is read only while one waits. */
export function findBlockedAsk(
  runtime: object,
  handle: string,
  paneKeyOf: () => string | null | undefined
): string | undefined {
  const asks = blockedAsksByRuntime.get(runtime)
  if (!asks || asks.size === 0) {
    return undefined
  }
  const paneKey = paneKeyOf()
  for (const ask of asks) {
    const samePane = Boolean(paneKey && ask.paneKey && isEquivalentPaneKey(paneKey, ask.paneKey))
    if (samePane || ask.handle === handle) {
      return ask.questionId
    }
  }
  return undefined
}

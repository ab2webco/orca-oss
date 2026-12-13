export type StructuredCreateAccount = { claudeAccountId?: string; codexAccountId?: string }

type Pending = StructuredCreateAccount & { armedAt: number }

// A create that never follows must not leak an account into a later chat of that worktree.
const PENDING_TTL_MS = 60_000
const pending = new Map<string, Pending>()

export function armStructuredCreateAccount(
  args: StructuredCreateAccount & { worktreeId: string },
  now: number = Date.now()
): void {
  const { worktreeId, claudeAccountId, codexAccountId } = args
  pending.set(worktreeId, { armedAt: now, claudeAccountId, codexAccountId })
}

/** Upstream's create call cannot carry an account; this adds the armed one, once, for that worktree. */
export function withPendingCreateAccount(
  method: string,
  params: unknown,
  now: number = Date.now()
): unknown {
  if (method !== 'agentSession.create' || typeof params !== 'object' || params === null) {
    return params
  }
  const worktree = (params as { worktree?: unknown }).worktree
  if (typeof worktree !== 'string' || !worktree.startsWith('id:')) {
    return params
  }
  const key = worktree.slice(3)
  const armed = pending.get(key)
  if (!armed) {
    return params
  }
  pending.delete(key)
  if (now - armed.armedAt > PENDING_TTL_MS) {
    return params
  }
  return {
    ...params,
    ...(armed.claudeAccountId ? { claudeAccountId: armed.claudeAccountId } : {}),
    ...(armed.codexAccountId ? { codexAccountId: armed.codexAccountId } : {})
  }
}

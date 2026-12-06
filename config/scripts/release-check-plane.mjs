// The release's multi-PR tickets with an unfinished part, read from Plane (ORCA-1339).
import { planStatus } from './release-check-plan.mjs'

const DONE_GROUPS = new Set(['completed', 'cancelled'])

const RETRY_DELAYS_MS = [1000, 3000]
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Why retries: the runtime can drop one of many back-to-back CLI calls (runtime_unavailable).
export async function withRetries(read, sleep = wait) {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await read()
    } catch {
      await sleep(delay)
    }
  }
  return read()
}

/** `{ state, updatedAt, texts }` for one ticket, newest text first, or `{ error }` once retries run out. */
export async function readTicket(id, runOrca, sleep = wait) {
  const args = ['plane', 'issue', id, '--comments', '--json']
  try {
    const result = JSON.parse(await withRetries(() => runOrca(args), sleep)).result
    const comments = [...(result?.comments ?? [])].sort((a, b) =>
      String(b.createdAt).localeCompare(String(a.createdAt))
    )
    return {
      state: result?.workItem?.state ?? null,
      updatedAt: result?.workItem?.updatedAt ?? null,
      texts: [...comments.map((comment) => comment.body), result?.workItem?.description]
    }
  } catch (error) {
    return {
      error: error instanceof Error ? error.message.split('\n')[0] : String(error)
    }
  }
}

// Why a small cap: each read is one `orca` process and one Plane request.
export async function readAll(ids, runOrca, concurrency = 4, sleep = wait) {
  const queue = [...new Set(ids)]
  const read = new Map()
  const worker = async () => {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      read.set(id, await readTicket(id, runOrca, sleep))
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker))
  return read
}

/**
 * Every ticket in `ids` whose split plan has a part left: `open` (neither merged nor ticketed) or
 * `ticketed` to a ticket that is not done. Tickets Plane did not answer come back in `unread`.
 */
export async function unfinishedPlans({
  ids,
  mergedPrs,
  runOrca,
  concurrency = 4,
  sleep = wait,
  tickets: read
}) {
  // Why `tickets`: the merged-ticket closer has already read these tickets, and each read is a Plane call.
  const tickets = read ?? (await readAll(ids, runOrca, concurrency, sleep))
  const plans = []
  for (const id of ids) {
    const read = tickets.get(id)
    if (!read.error) {
      plans.push({
        id,
        state: read.state?.name ?? null,
        parts: planStatus({ self: id, texts: read.texts, mergedPrs })
      })
    }
  }
  const children = plans.flatMap((plan) =>
    plan.parts.filter((part) => part.state === 'ticketed').flatMap((part) => part.tickets)
  )
  const childStates = await readAll(children, runOrca, concurrency, sleep)
  const childDone = (ticket) => DONE_GROUPS.has(childStates.get(ticket)?.state?.group)
  const withState = (part) =>
    part.state !== 'ticketed'
      ? part
      : {
          ...part,
          ticketStates: part.tickets.map((ticket) => ({
            id: ticket,
            state: childStates.get(ticket)?.state?.name ?? null
          }))
        }
  const left = (part) =>
    part.state === 'open' || (part.state === 'ticketed' && !part.tickets.every(childDone))
  return {
    planned: plans.filter((plan) => plan.parts.length > 0).length,
    tickets: plans
      .map((plan) => ({
        ...plan,
        parts: plan.parts.filter(left).map(withState)
      }))
      .filter((plan) => plan.parts.length > 0),
    unread: ids
      .filter((id) => tickets.get(id).error)
      .map((id) => ({ id, error: tickets.get(id).error }))
  }
}

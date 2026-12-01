import type { CommandHandler } from '../dispatch'

type Client = Parameters<CommandHandler>[0]['client']

/** The lead's current Run, or a new one; every member of a lead reports into it. */
export async function boundRunId(client: Client, from: string, objective: string): Promise<string> {
  const current = await client.call<{ run: { id: string } | null }>('orchestration.runCurrent', {
    from
  })
  if (current.result.run) {
    return current.result.run.id
  }
  const created = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
    objective,
    from
  })
  return created.result.run.id
}

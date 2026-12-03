import type { ElectronApplication } from '@stablyai/playwright-test'

type RuntimeCall = (event: unknown, args: { method: string }) => Promise<unknown>
type SeededAgent = { paneKey: string } & Record<string, unknown>

export type GameStateRendererSeed = {
  /** Agents added after the real ones, as a launch would report them. */
  agents?: SeededAgent[]
  /** Fields set on the real agents, by paneKey. */
  fields?: Record<string, Record<string, unknown>>
  /** Fields laid over game.state's result, such as hostCapacity. */
  state?: Record<string, unknown>
  /** Fields merged into game.state's config, keeping the rest of it (scene, render). */
  config?: Record<string, unknown>
}

/** A review in game.state's shape. */
export const seededReview = (
  number: number,
  state: string,
  ci: string,
  provider: 'github' | 'gitlab' = 'github'
) => ({
  provider,
  number,
  title: `${provider === 'gitlab' ? 'MR' : 'PR'} ${number}`,
  url:
    provider === 'gitlab'
      ? `https://gitlab.com/example/repo/-/merge_requests/${number}`
      : `https://github.com/example/repo/pull/${number}`,
  state,
  ci
})

/**
 * Changes what the renderer reads from game.state. Why the renderer's IPC: reviews and tickets come
 * from providers no E2E host reaches, and a member reads Done only for finished work (ORCA-1205).
 */
export async function seedRendererGameState(
  app: ElectronApplication,
  seed: GameStateRendererSeed
): Promise<void> {
  await app.evaluate(({ ipcMain }, { agents = [], fields = {}, state = {}, config = {} }) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, RuntimeCall> })
      ._invokeHandlers
    const real = handlers.get('runtime:call')!
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: { method: string }) => {
      const response = (await real(event, args)) as {
        result?: { agents?: { paneKey: string }[]; config?: Record<string, unknown> }
      }
      if (args.method === 'game.state' && response?.result?.agents) {
        response.result.agents = [
          ...response.result.agents.map((one) => ({ ...one, ...fields[one.paneKey] })),
          ...agents
        ]
        Object.assign(response.result, state)
        if (Object.keys(config).length > 0) {
          response.result.config = { ...response.result.config, ...config }
        }
      }
      return response
    })
  }, seed)
}

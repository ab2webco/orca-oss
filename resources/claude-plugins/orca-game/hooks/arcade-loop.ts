import { RUNNER_LEVEL_MS } from './arcade-runner-course'
import { arcadeWords } from './arcade-words'

export type ArcadeScreen = 'ready' | 'running' | 'paused' | 'held' | 'over'

const LEVEL_SHOWN_MS = 1500

/** The run a caption speaks of: its level, how long it has run, and the best before it. */
export type ArcadeRun = { level: number; ms: number; best: number }

/** The line over the sky: what the one key does now, or a new level for a moment while running. */
export const arcadeCaptionOf = (
  screen: ArcadeScreen,
  score: number,
  run?: ArcadeRun
): string | undefined => {
  const words = arcadeWords()
  switch (screen) {
    case 'ready':
      return words.ready
    case 'paused':
      return words.paused
    case 'held':
      return words.held
    case 'over':
      return run !== undefined && score > run.best ? words.best(score) : words.over(score)
    case 'running':
      return run !== undefined &&
        run.level > 1 &&
        run.ms - (run.level - 1) * RUNNER_LEVEL_MS < LEVEL_SHOWN_MS
        ? words.level(run.level)
        : undefined
  }
}

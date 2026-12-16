import type { EngineInterface, On, RenderElement, RenderInput } from 'claude-code'

import { readJevAdvisor } from './advisor-state'
import { cellWidthOf, fitCells } from './cell-width'
import { gameStrings, localizedNameOf } from './game-strings'
import { jevAlertsOf } from './jev-alerts'
import { leadWatchHoldOf } from './lead-watch-hold'
import { liveLineOf, liveStatusOf, liveTimerOf, type LiveState } from './live-line'
import { LIVE_EVERY_TICKS, readLiveBeat } from './live-turn'
import { headingNameOf } from './message-heading'
import { messageHeadingWords } from './message-heading-words'
import { currentScene, gameConfig, quest, ready, shownPhase } from './quest-runtime'
import { shownSpeaker } from './quest-state'
import { stewardMarkOf } from './steward-mark'
import { runtime as steward } from './steward-runtime'
import { terminalPalette, type TerminalPalette } from './terminal-palette'

const liveColorOf = (state: LiveState, palette: TerminalPalette): string =>
  state === 'working' ? palette.working : state === 'waiting' ? palette.waiting : palette.done

// Core's own band is left out, as the game's band did; another plugin's stays beneath.
const beneathOf = (drawn: RenderElement): RenderElement[] =>
  drawn.type === 'engine' ? [] : [drawn]

// Why a list: an empty one draws nothing, with no null beside RenderElement in the type.
async function liveRow(
  $: EngineInterface,
  e: RenderInput<'AbovePrompt'>
): Promise<RenderElement[]> {
  await readLiveBeat($)
  const turn = quest.turn
  if (turn === undefined || e.props.view.agentId !== undefined) {
    return []
  }
  const status = liveStatusOf(turn, await $.clock.now())
  const phase = shownPhase() ?? 'working'
  const name = headingNameOf(shownSpeaker(), localizedNameOf(currentScene().cards[phase].name))
  const line = liveLineOf(
    {
      state: status.state,
      name,
      phase,
      elapsedMs: status.elapsedMs,
      step: status.step ?? quest.caption,
      frame: Math.floor(quest.tick / LIVE_EVERY_TICKS)
    },
    messageHeadingWords()
  )
  const palette = terminalPalette()
  const color = liveColorOf(status.state, palette)
  const head = ` ${line.verb} ${line.time}`
  const room = e.props.bodyColumns - cellWidthOf(`${line.glyph} ${line.name}${head} · `)
  const mark = stewardMarkOf(steward.decisions, await $.clock.now(), gameConfig().timezone)
  const { Box, Text } = $.ui.resolve(e)
  return [
    <Box key="live" flexDirection="row">
      <Text color={color}>{line.glyph}</Text>
      <Text> </Text>
      <Text bold color={color} wrap="truncate-end">
        {line.name}
      </Text>
      <Text color={palette.dim} wrap="truncate-end">
        {head}
      </Text>
      {line.step === '' || room < 4 ? null : (
        <Text color={palette.dim} wrap="truncate-end">{` · ${fitCells(line.step, room)}`}</Text>
      )}
      {mark === null ? null : <Text color={palette.dim} wrap="truncate-end">{`  ${mark}`}</Text>}
    </Box>
  ]
}

// Why a row: watch lines the mod holds were invisible, so a 5 h hold went unseen (ORCA-1762).
async function heldRow(
  $: EngineInterface,
  e: RenderInput<'AbovePrompt'>
): Promise<RenderElement[]> {
  await readLiveBeat($)
  const hold = leadWatchHoldOf(await $.clock.now())
  if (hold === undefined || e.props.view.agentId !== undefined) {
    return []
  }
  const { Text } = $.ui.resolve(e)
  const text = gameStrings().text.leadWatchHeld(hold.count, liveTimerOf(hold.heldMs), hold.reason)
  return [
    <Text key="lead-watch-held" color={terminalPalette().waiting} wrap="truncate-end">
      {text}
    </Text>
  ]
}

/** Above the prompt the live line, then Jev's failures, stops and escalations; the team lives in the Team panel. */
export const registerTextLayer = (on: On): void => {
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) {
      return next(e)
    }
    await ready($)
    const config = gameConfig()
    if (config.mode === 'off') {
      return next(e)
    }
    const [beneath, advisor, live, held] = await Promise.all([
      config.hud ? next(e).then(beneathOf) : next(e).then((drawn) => [drawn]),
      config.hud ? readJevAdvisor($) : Promise.resolve(null),
      liveRow($, e),
      heldRow($, e)
    ])
    const alerts = jevAlertsOf(advisor)
    const palette = terminalPalette()
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {live}
        {held}
        {alerts.map((alert) => (
          <Text key={alert.key} color={palette[alert.tone]} wrap="truncate-end">
            {`Jev · ${alert.text}`}
          </Text>
        ))}
        {beneath}
      </Box>
    )
  })
}

import type { Register } from 'claude-code'

import { registerActionCommands } from './action-commands'
import { registerAdvisor } from './advisor-sync'
import { POLL_EVERY_MS, refresh, refreshSoon } from './fleet-sync'
import { watchFleet } from './fleet-watch'
import { questSessionStart, registerQuest } from './quest'
import { registerStewardCompact } from './steward-step'
import {
  contextHoldsPrompt,
  noteContextPhaseBefore,
  noteContextToolCall,
  noteContextTurnEnd,
  noteContextTurnStart,
  setContextStewardConfig
} from './steward-context'
import { noteAskNotification } from './steward-context-asks'
import { contextStewardConfigOf } from './steward-context-rules'
import { registerPaneSession } from './pane-session'
import { markLeadStarted, startOrRearmLead, unmarkLeadStarted } from './lead-autostart'
import { registerLeadBrief } from './lead-brief'
import { registerStateCommand } from './state-command'
import { noteStewardPrompt, noteStewardToolCall, noteStewardTurnComplete } from './steward'
import { registerTextLayer } from './text-layer'
import { registerLeadName, syncLeadName } from './lead-name'
import { isGameLeadCommand, isMadeLeadOutput } from './lead-started'
import { noteSubagentCall, noteSubagentDone, runningLeadSubagents } from './lead-subagents'
import { questToolCall, questTurnComplete } from './quest-turns'
import { bumpLive, liveAsk, liveTurnEnd, liveTurnStart } from './live-turn'
import { gameToolDenyOf } from './tool-guards'
import {
  isLeadWatchRunning,
  noteLeadWatchTurnEnd,
  noteLeadWatchTurnStart,
  syncLeadWatch,
  withLeadWatchNote
} from './lead-watch-delivery'

export const register: Register = (on, options) => {
  setContextStewardConfig(contextStewardConfigOf(options))
  registerQuest(on)
  registerStewardCompact(on)
  registerPaneSession(on)
  registerTextLayer(on)
  registerAdvisor(on)
  registerLeadName(on)
  registerLeadBrief(on)
  registerActionCommands(on)
  registerStateCommand(on)

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await questSessionStart($).catch(() => undefined)
    // Why the poll stays: PR and CI changes, paired hosts and an older Orca push nothing.
    $.clock.every(POLL_EVERY_MS, () => {
      void refreshSoon($).catch(() => undefined)
      void syncLeadName($).catch(() => undefined)
      void syncLeadWatch($).catch(() => undefined)
    })
    void watchFleet($, () => void refreshSoon($).catch(() => undefined)).catch(() => undefined)
    // Why not awaited: the skill runs once the session is idle, and session.start must not wait on it.
    void startOrRearmLead($)
      .catch(() => undefined)
      .then(() => syncLeadWatch($))
      .catch(() => undefined)
    return started
  })

  on('turn.start', async ($, e, next) => {
    noteContextTurnStart(e.agentId)
    if (e.agentId === undefined) {
      noteAskNotification(e.text)
      noteLeadWatchTurnStart()
      liveTurnStart(await $.clock.now())
      void bumpLive($)
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    questTurnComplete(e.agentId)
    noteStewardTurnComplete($, e.agentId)
    noteContextTurnEnd($, e, isLeadWatchRunning())
    if (e.agentId === undefined) {
      noteLeadWatchTurnEnd($)
      liveTurnEnd(e, await $.clock.now())
      void bumpLive($)
      void refreshSoon($).catch(() => undefined)
      void syncLeadName($).catch(() => undefined)
    } else {
      noteSubagentDone(runningLeadSubagents, e.agentId)
    }
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    // Why every call goes through it: the steward reads each main call's outcome (ORCA-1242).
    const run = async (input: typeof e) => {
      const refusal = await gameToolDenyOf($, input)
      const answered = refusal === null ? await next(input) : { deny: refusal }
      noteContextPhaseBefore(e)
      noteStewardToolCall($, e, answered)
      noteContextToolCall(e, answered, await $.clock.now())
      return answered
    }
    questToolCall(String(e.tool), e, e.agentId)
    if (e.agentId === undefined && String(e.tool) === 'AskUserQuestion') {
      const close = liveAsk(e, await $.clock.now())
      void bumpLive($)
      try {
        return await run(e)
      } finally {
        close()
        void bumpLive($)
      }
    }
    if (e.agentId !== undefined) {
      noteSubagentCall(runningLeadSubagents, e.agentId, String(e.tool), await $.clock.now())
    } else if (String(e.tool) === 'Bash') {
      const command: unknown = Reflect.get(e, 'command')
      if (isGameLeadCommand(command)) {
        // Why after the call: only its output says whether this session or another pane leads.
        const answered = await run(e)
        await (isMadeLeadOutput(answered.result) ? markLeadStarted($) : unmarkLeadStarted($)).catch(
          () => undefined
        )
        // Why before the result returns: the lead's next step is arming a watch the mod now runs.
        await syncLeadWatch($).catch(() => undefined)
        void refresh($)
          .then(() => syncLeadWatch($))
          .catch(() => undefined)
        return withLeadWatchNote(answered)
      }
    }
    return run(e)
  })

  on('prompt.submit', async ($, e, next) => {
    noteAskNotification(e.text)
    await noteStewardPrompt($, e.text, e.origin.kind).catch(() => undefined)
    // Why before next: on a cold cache the turn should run on the conversation Haiku chose.
    const held = await contextHoldsPrompt($, e).catch(() => null)
    return held === null ? next(e) : { drop: held }
  })
}

/** What the mod reads from `orca game watch --lead` and what it submits to the lead (ORCA-1338). */

type WatchLines = { lines: string[]; rest: string; isTicked: boolean }

// Why only these: the watch's other output (a usage error, a stack) is not the lead's to act on.
const DELIVERED = /^(alert|report) /

/** What the CLI prints each round when the mod asks with this env, so a watch that stops reading shows (ORCA-1750). */
export const WATCH_TICKS_ENV = 'ORCA_GAME_WATCH_TICKS'
const TICK = 'tick'

/** The `alert` and `report` lines in a piece of output, with a line it cut kept for the next piece. */
export const watchLinesOf = (rest: string, text: string): WatchLines => {
  const lines = `${rest}${text}`.split('\n')
  const cut = lines.pop() ?? ''
  const whole = lines.map((line) => line.trimEnd())
  return {
    lines: whole.filter((line) => DELIVERED.test(line)),
    rest: cut,
    isTicked: whole.includes(TICK)
  }
}

/** The alert the lead reads once the mod restarted a watch that went silent (ORCA-1750). */
export const leadWatchStalledAlertOf = (seconds: number): string =>
  `alert lead watch went silent for ${seconds} s (no line, no tick), so the orca-game mod ended and restarted it; reports held meanwhile come with the new watch.`

// Why a cap: one prompt per batch keeps a burst after a reconnect from flooding a single turn.
export const LINES_PER_PROMPT = 40

/** What the lead reads once a session, ahead of its first lines: later prompts carry the lines alone (ORCA-1664). */
export const LEAD_WATCH_PREAMBLE = [
  'Orca: the orca-game mod runs your lead watch (`game watch --lead`) and restarts it when it ends: do not arm another.',
  'It hands you its lines in a row like this one, ahead of a one-line prompt with their count (all the person sees); later rows skip this preamble. Act on each line as your lead rules say.',
  'Before you act on a `report` line, read its message whole: `"$ORCA_GAME_CLI" orchestration inbox --id <id>` with its `read:` id.'
].join('\n')

/** The prompt that hands the lead what its watch printed since it last delivered. */
export const leadWatchPromptOf = (lines: readonly string[], hasPreamble = true): string =>
  (hasPreamble ? [LEAD_WATCH_PREAMBLE, '', ...lines] : lines).join('\n')

/** A watch delivery as the lead's transcript shows it and as the model reads it (ORCA-1696). */
export type LeadWatchDelivery = { text: string; hidden: string }

// Why: a later delivery has no preamble, and a bare hidden row reads as unrelated to the count after it.
export const LEAD_WATCH_HIDDEN_HEAD = 'Lead watch lines for the count prompt below:'

/** One short visible line counting the notices, and the preamble (or a lead-in) and lines in a hidden row. */
export const leadWatchDeliveryOf = (
  lines: readonly string[],
  hasPreamble: boolean,
  noticesOf: (reports: number, alerts: number) => string
): LeadWatchDelivery => ({
  text: noticesOf(
    lines.filter((line) => line.startsWith('report ')).length,
    lines.filter((line) => line.startsWith('alert ')).length
  ),
  hidden: hasPreamble ? leadWatchPromptOf(lines) : [LEAD_WATCH_HIDDEN_HEAD, ...lines].join('\n')
})

// Why the prefixes: the engine gives a row only its text, and the count line is the one delivery text of this shape (ORCA-1700).
const COUNT_LINE = /^(Orca team|Equipo Orca): \S[^\n]*$/

/** Whether a prompt the mod submitted is a delivery's count line, which the terminal folds into one dim line. */
export const isLeadWatchCountLine = (text: string): boolean => COUNT_LINE.test(text)

/** What the lead reads when the mod cannot run its watch, so it arms one itself. */
export const leadWatchFailedPromptOf = (cli: string, why: string): string =>
  [
    `Orca: the orca-game mod could not run your lead watch (\`${cli} game watch --lead\` ended at once${why === '' ? '' : `: ${why}`}).`,
    'Arm it yourself now with the Monitor tool, as your lead rules say, and re-arm it when it ends.'
  ].join('\n')

/** One delivery: the watch's lines, or the mod's failure with any lines the watch printed first. */
export const deliveryTextOf = (
  lines: readonly string[],
  failure: string | undefined,
  hasPreamble = true
): string =>
  failure === undefined
    ? leadWatchPromptOf(lines, hasPreamble)
    : [failure, ...(lines.length > 0 ? ['', 'It printed these lines first:', ...lines] : [])].join(
        '\n'
      )

const LEAD_WATCH = /\bgame\s+watch\b[^\n]*--lead\b/

/** Whether a Bash or Monitor command starts the lead's watch. */
export const isLeadWatchCommand = (command: unknown): boolean =>
  typeof command === 'string' && LEAD_WATCH.test(command)

/** What the lead reads after `game lead`'s rules while the mod runs its watch, so it never tries to arm one (ORCA-1749). */
export const LEAD_WATCH_RUN_BY_MOD =
  'Orca: in this pane the orca-game mod already runs your lead watch (`game watch --lead`), restarts it when it ends, and submits each `alert` and `report` line to you as a prompt once you are idle. Arm none: skip the watch step of your lead rules and the lead skill, and never start `game watch --lead` with the Monitor tool or any other way. If a prompt says the mod could not run it, arm it yourself then.'

/** Why the mod refuses a second lead watch while its own runs. */
export const LEAD_WATCH_DENY =
  "Orca's orca-game mod already runs `game watch --lead` for this lead: it submits each `alert` and `report` line to you as a prompt once you are idle at an empty prompt, and restarts the watch when it ends. Do not arm another one (two watches split your reports); act on those prompts. If one says the mod could not run it, arm it yourself then."

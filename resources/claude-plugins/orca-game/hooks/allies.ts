// Jev's `advisor` value (orca-jev-mod-skills, AdvisorState version 1), only the fields the strip draws.
export type AdvisorAgent = {
  id: string
  title: string
  model: string | null
  /** Absent from an item this build cannot read; null when Jev set none. */
  effort: string | number | null
  /** Why Jev picked the model (`lowered`, `kept-unsure`…); one this build does not know stays as text. */
  why: string | null
  verdict: string
}
type AdvisorCi = {
  id: string
  status: 'watching' | 'success' | 'failure'
  text: string
}
type AdvisorNotice = {
  id: string
  level: 'info' | 'warn' | 'block'
  text: string
}
export type Advisor = {
  line: string | null
  model: string | null
  effort: string | number | null
  subagents: readonly AdvisorAgent[]
  ci: readonly AdvisorCi[]
  notices: readonly AdvisorNotice[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isText = (value: unknown): value is string => typeof value === 'string'

const isTextOrNull = (value: unknown): value is string | null => value === null || isText(value)

const oneOf =
  <T extends string>(values: readonly T[]) =>
  (value: unknown): value is T =>
    isText(value) && (values as readonly string[]).includes(value)

const isCiStatus = oneOf(['watching', 'success', 'failure'] as const)
const isLevel = oneOf(['info', 'warn', 'block'] as const)

const listOf = <T>(
  value: unknown,
  read: (item: Record<string, unknown>) => T | null
): T[] | null => {
  if (!Array.isArray(value)) {
    return null
  }
  // Why per item: one row Jev adds later must not take its whole line and band away.
  return value.flatMap((item) => {
    const parsed = isRecord(item) ? read(item) : null
    return parsed === null ? [] : [parsed]
  })
}

const isEffort = (value: unknown): value is string | number | null =>
  value === null || isText(value) || typeof value === 'number'

const agentOf = (raw: Record<string, unknown>): AdvisorAgent | null =>
  isText(raw.id) && isText(raw.title) && isTextOrNull(raw.model) && isText(raw.verdict)
    ? {
        id: raw.id,
        title: raw.title,
        model: raw.model,
        effort: isEffort(raw.effort) ? raw.effort : null,
        why: isText(raw.why) ? raw.why : null,
        verdict: raw.verdict
      }
    : null

const ciOf = (raw: Record<string, unknown>): AdvisorCi | null =>
  isText(raw.id) && isCiStatus(raw.status) && isText(raw.text)
    ? { id: raw.id, status: raw.status, text: raw.text }
    : null

const noticeOf = (raw: Record<string, unknown>): AdvisorNotice | null =>
  isText(raw.id) && isLevel(raw.level) && isText(raw.text)
    ? { id: raw.id, level: raw.level, text: raw.text }
    : null

// Read without depending on Jev: any version or shape this build does not know is no Jev at all.
export const advisorOf = (value: unknown): Advisor | null => {
  if (!isRecord(value) || value.version !== 1) {
    return null
  }
  const { line, model, effort } = value
  if (!isTextOrNull(line) || !isTextOrNull(model) || !isEffort(effort)) {
    return null
  }
  const subagents = listOf(value.subagents, agentOf)
  const ci = listOf(value.ci, ciOf)
  const notices = listOf(value.notices, noticeOf)
  if (subagents === null || ci === null || notices === null) {
    return null
  }
  return { line, model, effort, subagents, ci, notices }
}

const oneLine = (text: string): string => (text.trim().split('\n')[0] ?? '').trim()
const NOTICE_MARK: Readonly<Record<AdvisorNotice['level'], string>> = {
  info: '·',
  warn: '!',
  block: '✖'
}

/** A CI run's words on one line. */
export const ciLineOf = (run: AdvisorCi): string => oneLine(run.text)

/** A notice's words on one line, behind its level mark. */
export const noticeLineOf = (notice: AdvisorNotice): string =>
  `${NOTICE_MARK[notice.level]} ${oneLine(notice.text)}`

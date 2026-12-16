import { CLAUDE_PICKER_EFFORTS } from './claude-model-picker-screen'

/** A model `orca game model` can land on in Claude's `/model` picker, and the version it asks for. */
export type ClaudeSteerModel = {
  id: string
  /** The picker row's label: `Opus`, `Opus (1M context)`, `Default`. */
  label: string
  /** `5.5` for a full id; null for an alias, which takes whatever its row serves. */
  version: string | null
}

const FULL_ID = /^claude-(fable|opus|sonnet|haiku)-(\d+)-(\d+)(?:-\d{8})?(\[1m\])?$/i
const ALIAS = /^(default|fable|opus|sonnet|haiku)(\[1m\])?$/i
const ROW = /^(?:❯\s*)?\d{1,2}\.\s+(\S.*)$/

const titled = (family: string): string =>
  family.charAt(0).toUpperCase() + family.slice(1).toLowerCase()

/** A full Claude id (`claude-opus-5-5`, `claude-opus-5-5[1m]`) or a picker alias (`opus`); null otherwise. */
export function claudeSteerModelOf(raw: string): ClaudeSteerModel | null {
  const value = raw.trim()
  const full = FULL_ID.exec(value)
  const alias = full ? null : ALIAS.exec(value)
  const match = full ?? alias
  if (!match) {
    return null
  }
  const family = titled(match[1])
  const wide = Boolean(full ? full[4] : match[2])
  return {
    id: value.toLowerCase(),
    label: wide ? `${family} (1M context)` : family,
    version: full ? `${full[2]}.${full[3]}` : null
  }
}

export function isClaudePickerEffort(effort: string): boolean {
  return (CLAUDE_PICKER_EFFORTS as readonly string[]).includes(effort)
}

const compact = (text: string): string => text.replace(/\s+/g, '').toLowerCase()

/**
 * The version the picker row for `model` says it serves when that is not the one asked for, else
 * null. Why: the picker lists families (`Opus`), so `claude-opus-4-1` would land on Opus 5.5 unseen.
 */
export function claudePickerVersionMismatchOf(
  screenText: string | null,
  model: ClaudeSteerModel
): string | null {
  if (!model.version || !screenText) {
    return null
  }
  const family = model.label.split(' ')[0]
  for (const line of screenText.split('\n').map((one) => one.trim())) {
    const row = ROW.exec(line)
    if (!row) {
      continue
    }
    const [head, ...rest] = row[1].split(/\s{2,}/)
    if (compact(head.replace(/\s*✔\s*$/, '')) !== compact(model.label)) {
      continue
    }
    const served = new RegExp(`\\b${family}\\s+(\\d+(?:\\.\\d+)?)\\b`, 'i').exec(rest.join(' '))
    return served && served[1] !== model.version ? served[1] : null
  }
  return null
}

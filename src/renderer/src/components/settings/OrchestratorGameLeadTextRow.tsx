import { useState } from 'react'
import { parseGameLead, type OrchestratorGameLead } from '../../../../shared/orchestrator-game-lead'
import { Input } from '../ui/input'
import { SettingsRow } from './SettingsFormControls'

type LeadTextKey = 'cap' | 'label' | 'agent' | 'model' | 'effort' | 'compactionLimit'
export type LeadField = { key: LeadTextKey; label: string; invalid: string }

const isCount = (key: LeadTextKey): boolean => key === 'cap' || key === 'compactionLimit'

// Why: a typed count is text; anything but digits stays a string so the parser refuses it.
const rawOf = (key: LeadTextKey, text: string): string | number =>
  isCount(key) && /^\d+$/.test(text) ? Number(text) : text

export function LeadTextRow({
  field,
  stored,
  description,
  placeholder,
  onCommit
}: {
  field: LeadField
  stored: string
  description: string
  placeholder: string
  onCommit: (value: OrchestratorGameLead[LeadTextKey] | undefined) => void
}): React.JSX.Element {
  const [draft, setDraft] = useState(stored)
  const [isInvalid, setIsInvalid] = useState(false)
  const commit = (): void => {
    const text = draft.trim()
    if (text === stored) {
      setIsInvalid(false)
      return
    }
    if (text === '') {
      setIsInvalid(false)
      onCommit(undefined)
      return
    }
    const value = parseGameLead({ [field.key]: rawOf(field.key, text) }).value?.[field.key]
    setIsInvalid(value === undefined)
    if (value !== undefined) {
      onCommit(value)
    }
  }

  return (
    <SettingsRow
      label={field.label}
      description={
        <>
          {description}
          {isInvalid ? (
            <span role="alert" className="block text-destructive">
              {field.invalid}
            </span>
          ) : null}
        </>
      }
      control={
        <Input
          aria-label={field.label}
          aria-invalid={isInvalid}
          value={draft}
          placeholder={placeholder}
          inputMode={isCount(field.key) ? 'numeric' : undefined}
          spellCheck={false}
          className="h-8 w-40 text-xs md:text-xs"
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              commit()
            }
          }}
        />
      }
    />
  )
}

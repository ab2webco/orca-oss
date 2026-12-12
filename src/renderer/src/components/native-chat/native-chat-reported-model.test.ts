import { describe, expect, it } from 'vitest'
import type { SessionOptionDescriptor } from '../../../../shared/native-chat-session-options'
import { withReportedNativeChatModel } from './native-chat-reported-model'
import { nativeChatModelPillLabel } from './native-chat-session-option-labels'

function modelDescriptor(
  valueSource: SessionOptionDescriptor['valueSource'],
  currentValue?: string
): SessionOptionDescriptor {
  return {
    id: 'model',
    label: 'Model',
    category: 'model',
    kind: {
      type: 'select',
      currentValue,
      choices: [
        { value: 'opus', label: 'Opus 5.5' },
        { value: 'sonnet', label: 'Sonnet 5.5' }
      ]
    },
    valueSource,
    settable: true
  }
}

const effort: SessionOptionDescriptor = {
  id: 'effort',
  label: 'Effort',
  kind: { type: 'select', choices: [] },
  valueSource: 'unknown',
  settable: true
}

function pill(snapshot: SessionOptionDescriptor[]): string {
  return nativeChatModelPillLabel(snapshot.find((d) => d.category === 'model')!)
}

describe('withReportedNativeChatModel', () => {
  it('names the reported model on the pill instead of a generic "Model"', () => {
    const before = [modelDescriptor('unknown'), effort]
    expect(pill(before)).toBe('Model')
    const after = withReportedNativeChatModel(before, 'Opus 5.5')
    expect(pill(after)).toBe('Opus 5.5')
    const model = after.find((d) => d.category === 'model')!
    expect(model.valueSource).toBe('reported')
    expect(model.kind).toMatchObject({ currentValue: 'opus' })
    expect(after[1]).toBe(effort)
  })

  it('shows a model the catalog does not list without adding a row for it', () => {
    const after = withReportedNativeChatModel([modelDescriptor('unknown')], 'Haiku 5.5')
    expect(pill(after)).toBe('Haiku 5.5')
    const kind = after[0].kind as { choices: unknown[] }
    expect(kind.choices).toHaveLength(2)
  })

  it("keeps Orca's own value over a report, and changes nothing without one", () => {
    const applied = [modelDescriptor('applied', 'sonnet')]
    expect(withReportedNativeChatModel(applied, 'Opus 5.5')).toBe(applied)
    const unknown = [modelDescriptor('unknown')]
    expect(withReportedNativeChatModel(unknown, null)).toBe(unknown)
    expect(withReportedNativeChatModel(unknown, '  ')).toBe(unknown)
  })

  it('names the row the status line resolved as Claude does, so it reads Opus 5.5 and stays checked', () => {
    const familyRows = modelDescriptor('reported', 'opus')
    const kind = familyRows.kind as { choices: { value: string; label: string }[] }
    kind.choices = [
      { value: 'opus', label: 'Opus' },
      { value: 'sonnet', label: 'Sonnet' }
    ]
    const after = withReportedNativeChatModel([familyRows], 'Opus 5.5')
    expect(pill(after)).toBe('Opus 5.5')
    expect(after[0].kind).toMatchObject({
      currentValue: 'opus',
      choices: [
        { value: 'opus', label: 'Opus 5.5' },
        { value: 'sonnet', label: 'Sonnet' }
      ]
    })
    // A report naming another model than the resolved one leaves the rows alone.
    const stale = [modelDescriptor('reported', 'sonnet')]
    expect(withReportedNativeChatModel(stale, 'Opus 5.5')).toBe(stale)
  })
})

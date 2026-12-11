import { describe, expect, it } from 'vitest'
import type { SessionOptionDescriptor } from '../../../../shared/native-chat-session-options'
import {
  filterModelPickerChoices,
  modelPickerLayout,
  modelPickerPillLabel,
  modelPickerSections
} from './native-chat-model-picker-model'

const MODELS = [
  { value: 'opus-5-5', label: 'Opus 5.5' },
  { value: 'sonnet-5-5', label: 'Sonnet 5.5' },
  { value: 'haiku-5-5', label: 'Haiku 5.5' },
  { value: 'opus-4-8', label: 'Opus 4.8' },
  { value: 'sonnet-4-6', label: 'Sonnet 4.6' }
]

function select(
  id: string,
  currentValue: string | undefined,
  choices: { value: string; label: string }[],
  valueSource: SessionOptionDescriptor['valueSource'] = 'reported'
): SessionOptionDescriptor {
  return {
    id,
    label: id,
    ...(id === 'model' ? { category: 'model' as const } : {}),
    kind: { type: 'select', currentValue, choices },
    valueSource,
    settable: true
  }
}

describe('modelPickerPillLabel', () => {
  const effort = select('effort', 'medium', [
    { value: 'low', label: 'Low' },
    { value: 'medium', label: 'Medium' }
  ])

  it('joins the model and its effort', () => {
    expect(modelPickerPillLabel(select('model', 'opus-5-5', MODELS), effort)).toBe(
      'Opus 5.5 · Medium'
    )
  })

  it('names only the model when there is no effort or it is unknown', () => {
    expect(modelPickerPillLabel(select('model', 'opus-5-5', MODELS), null)).toBe('Opus 5.5')
    expect(
      modelPickerPillLabel(select('model', 'opus-5-5', MODELS), {
        ...effort,
        valueSource: 'unknown'
      })
    ).toBe('Opus 5.5')
  })

  it('falls back to "Model" while the model is unknown', () => {
    expect(modelPickerPillLabel(select('model', undefined, MODELS, 'unknown'), effort)).toBe(
      'Model'
    )
  })
})

describe('modelPickerSections', () => {
  it('lists the newest models and folds the rest under "more"', () => {
    const sections = modelPickerSections(MODELS, 'opus-5-5', 3)
    expect(sections.primary.map((choice) => choice.value)).toEqual([
      'opus-5-5',
      'sonnet-5-5',
      'haiku-5-5'
    ])
    expect(sections.older.map((choice) => choice.value)).toEqual(['opus-4-8', 'sonnet-4-6'])
  })

  it('never hides the current model among the older ones', () => {
    const sections = modelPickerSections(MODELS, 'sonnet-4-6', 3)
    expect(sections.primary.map((choice) => choice.value)).toEqual([
      'opus-5-5',
      'sonnet-5-5',
      'sonnet-4-6'
    ])
    expect(sections.older.map((choice) => choice.value)).toEqual(['haiku-5-5', 'opus-4-8'])
  })

  it('has no older section when everything fits', () => {
    expect(modelPickerSections(MODELS.slice(0, 2), 'opus-5-5', 3).older).toEqual([])
  })
})

describe('filterModelPickerChoices', () => {
  it('matches label or value, ignoring case and spaces around the query', () => {
    expect(filterModelPickerChoices(MODELS, '  SONNET ').map((choice) => choice.value)).toEqual([
      'sonnet-5-5',
      'sonnet-4-6'
    ])
    expect(filterModelPickerChoices(MODELS, '4-8').map((choice) => choice.value)).toEqual([
      'opus-4-8'
    ])
  })

  it('returns every choice for an empty query', () => {
    expect(filterModelPickerChoices(MODELS, '   ')).toHaveLength(5)
  })
})

describe('modelPickerLayout', () => {
  const effort = select('effort', 'high', [
    { value: 'low', label: 'Low' },
    { value: 'high', label: 'High' }
  ])
  const fast: SessionOptionDescriptor = {
    id: 'fastMode',
    label: 'Fast mode',
    kind: { type: 'boolean', currentValue: false },
    valueSource: 'reported',
    settable: true
  }

  it('takes a model list with an effort select and known on/off toggles', () => {
    const model = select('model', 'opus-5-5', MODELS)
    expect(modelPickerLayout([model, effort, fast])).toEqual({ model, effort, toggles: [fast] })
    expect(modelPickerLayout([model])).toEqual({ model, effort: null, toggles: [] })
  })

  it('leaves the old pills to anything it cannot show truthfully', () => {
    const model = select('model', 'opus-5-5', MODELS)
    const unknownToggle = {
      ...fast,
      kind: { type: 'boolean', currentValue: undefined }
    } as SessionOptionDescriptor
    const flipOnly = { ...fast, action: { type: 'toggle-command' } } as SessionOptionDescriptor
    const agentPicker = { ...model, action: { type: 'agent-picker' } } as SessionOptionDescriptor
    expect(modelPickerLayout([model, unknownToggle])).toBeNull()
    expect(modelPickerLayout([model, flipOnly])).toBeNull()
    expect(modelPickerLayout([agentPicker])).toBeNull()
    expect(modelPickerLayout([effort, fast])).toBeNull()
    expect(modelPickerLayout([select('model', 'a', [{ value: 'a', label: 'A' }])])).toBeNull()
  })
})

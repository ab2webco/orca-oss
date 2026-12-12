import { describe, expect, it } from 'vitest'
import { planMenuOptionLabel, readPlanMenuFromScreen } from './native-chat-plan-menu'

// Claude Code 2.1.345, measured in a pty after ExitPlanMode (auto mode available).
const MENU = [
  'Ready to code?',
  "Here is Claude's plan:",
  '╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌',
  'Add one line to README.md',
  '╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌',
  '──────────────────────────────────',
  'Would you like to proceed?',
  '❯ 1. Yes, and use auto mode',
  '  2. Yes, manually approve edits',
  '  3. Tell Claude what to change',
  '    shift+tab to approve with this feedback',
  'ctrl+g to edit in Vim · ~/plans/x.md · esc to cancel'
].join('\n')

describe('readPlanMenuFromScreen', () => {
  it('reads the numbered options and tells approvals from the feedback row', () => {
    expect(readPlanMenuFromScreen(MENU)).toEqual({
      options: [
        { key: '1', kind: 'approve', label: 'Yes, and use auto mode' },
        { key: '2', kind: 'approve', label: 'Yes, manually approve edits' },
        { key: '3', kind: 'feedback', label: 'Tell Claude what to change' }
      ]
    })
  })

  it('reads the older four-option menu and keeps its numbering', () => {
    const older = [
      'Would you like to proceed?',
      '❯ 1. Yes, clear context and auto-accept edits',
      '  2. Yes, auto-accept edits',
      '  3. Yes, manually approve edits',
      '  4. No, keep planning'
    ].join('\n')
    expect(readPlanMenuFromScreen(older)?.options.map((o) => [o.key, o.kind])).toEqual([
      ['1', 'approve'],
      ['2', 'approve'],
      ['3', 'approve'],
      ['4', 'feedback']
    ])
  })

  it('survives the serializer dropping spaces and the selection arrow moving', () => {
    const squeezed = [
      'Wouldyoulike toproceed?',
      '  1. Yes, and use auto mode',
      '❯ 2.Yes,manuallyapproveedits',
      '  3.TellClaudewhattochange'
    ].join('\n')
    expect(readPlanMenuFromScreen(squeezed)?.options.map((o) => [o.key, o.kind])).toEqual([
      ['1', 'approve'],
      ['2', 'approve'],
      ['3', 'feedback']
    ])
  })

  it('reads nothing when no plan menu is on screen', () => {
    expect(readPlanMenuFromScreen('❯ 1. an ordinary numbered list item\n2. another')).toBeNull()
    expect(readPlanMenuFromScreen(null)).toBeNull()
  })

  it('does not take a numbered list in the plan for the menu', () => {
    const withPlan = [
      "Here is Claude's plan:",
      '1. Edit README.md',
      '2. Run the tests',
      'Would you like to proceed?',
      '❯ 1. Yes, and use auto mode',
      '  2. Yes, manually approve edits',
      '  3. Tell Claude what to change'
    ].join('\n')
    expect(readPlanMenuFromScreen(withPlan)?.options).toHaveLength(3)
  })
})

describe('planMenuOptionLabel', () => {
  const label = (text: string, kind: 'approve' | 'feedback' = 'approve') =>
    planMenuOptionLabel({ key: '1', kind, label: text })

  it('names each approval by what it does, even when the serializer ate the spaces', () => {
    expect(label('Yes, and use auto mode')).toBe('Approve and use auto mode')
    expect(label('Yes,anduseautomode')).toBe('Approve and use auto mode')
    expect(label('Yes, manually approve edits')).toBe('Approve, then review each edit')
    expect(label('Yes, auto-accept edits')).toBe('Approve and accept edits')
    expect(label('Yes, clear context and auto-accept edits')).toBe(
      'Approve, clear context and accept edits'
    )
  })

  it('keeps the TUI wording for a row it does not know, and names the feedback rows', () => {
    expect(label('Yes, and bypass everything')).toBe('Yes, and bypass everything')
    expect(label('Tell Claude what to change', 'feedback')).toBe('Request changes')
    expect(label('No, keep planning', 'feedback')).toBe('Keep planning')
  })
})

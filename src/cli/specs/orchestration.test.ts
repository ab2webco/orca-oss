import { describe, expect, it } from 'vitest'

import { ORCHESTRATION_COMMAND_SPECS } from './orchestration'
import { formatCommandHelp } from '../help'

function sendHelp(): string {
  const found = ORCHESTRATION_COMMAND_SPECS.find(
    (entry) => entry.path.join(' ') === 'orchestration send'
  )
  if (!found) {
    throw new Error('Missing orchestration send spec')
  }
  return formatCommandHelp(found)
}

describe('orchestration send help', () => {
  it('lists the allowed --type values', () => {
    expect(sendHelp()).toContain(
      'status|dispatch|worker_done|merge_ready|escalation|handoff|decision_gate|question|heartbeat'
    )
  })

  it('lists the allowed --priority values and the default', () => {
    expect(sendHelp()).toContain('normal|high|urgent (default normal)')
  })
})

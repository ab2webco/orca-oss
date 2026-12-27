import { describe, expect, it } from 'vitest'
import es from './locales/es.json'

// ORCA-1783: rows under Leads said Líder while the heading and default name say Lead.
describe('the lead word in the es Team view', () => {
  it('names an unnamed lead with the word its Leads heading uses', () => {
    expect(es.teamSidebar.leads.title).toBe('Leads')
    expect(es.settings.gameNames.leadPlaceholder).toBe('Lead')
    expect(es.teamPanel.lead.badge).toBe('Lead')
  })
})

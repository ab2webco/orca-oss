import { describe, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../../../shared/constants'
import { ClaudeSubagentNavigationSetting } from './ClaudeSubagentNavigationSetting'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback: string) => fallback
}))

function row(settings: object, updateSettings = vi.fn()) {
  const element = ClaudeSubagentNavigationSetting({
    settings: { ...getDefaultSettings('/tmp'), ...settings },
    updateSettings
  }) as unknown as { props: { checked: boolean; onChange: () => void } }
  return { props: element.props, updateSettings }
}

describe('ClaudeSubagentNavigationSetting', () => {
  it('is on by default and turns the setting off', () => {
    const { props, updateSettings } = row({})
    expect(props.checked).toBe(true)
    props.onChange()
    expect(updateSettings).toHaveBeenCalledWith({ claudeSubagentNavigationEnabled: false })
  })

  it('turns it back on from off', () => {
    const { props, updateSettings } = row({ claudeSubagentNavigationEnabled: false })
    expect(props.checked).toBe(false)
    props.onChange()
    expect(updateSettings).toHaveBeenCalledWith({ claudeSubagentNavigationEnabled: true })
  })
})

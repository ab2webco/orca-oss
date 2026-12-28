// @vitest-environment happy-dom

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '@/i18n/i18n'

vi.mock('@/store', () => ({
  useAppStore: (select: (s: unknown) => unknown) => select({ settings: null })
}))
vi.mock('@/components/sidebar/use-sidebar-host-scope-options', () => ({
  useSidebarHostScopeOptions: () => ({ hostOptions: HOSTS })
}))
const HOSTS = [{ id: 'local', label: 'Este equipo' }]

const { useTeamSidebarHostLabel } = await import('./team-sidebar-host-label')

afterEach(async () => {
  cleanup()
  await i18n.changeLanguage('en')
})

describe('useTeamSidebarHostLabel', () => {
  // Why (ORCA-1783): a cached labeler kept "This computer" after a switch to Spanish.
  it("relabels this machine when the language changes, and never as the registry's Este equipo", async () => {
    const { result } = renderHook(() => useTeamSidebarHostLabel())
    const english = result.current
    expect(english('local')).toMatch(/^This (Mac|computer)$/)

    await act(async () => {
      await i18n.changeLanguage('es')
    })

    // Why a new labeler: the project rows memoize on it, so the same one kept their English label.
    expect(result.current).not.toBe(english)
    expect(result.current('local')).toMatch(/^Esta (Mac|computadora)$/)
  })
})

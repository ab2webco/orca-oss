import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClaudeAccountRowNotice, ClaudeTokenBadge } from './ClaudeTokenAccountLine'
import { colors } from '../theme/mobile-theme'

vi.mock('react-native', () => ({
  StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
  View: 'View'
}))
vi.mock('../theme/dynamic-type-text', () => ({ Text: 'Text' }))
vi.mock('lucide-react-native', () => ({ KeyRound: 'KeyRound' }))

const TOKEN = {
  check: 'Token rejected — run claude setup-token again',
  tone: 'negative' as const,
  term: { expiry: 'Expires about Nov 15, 2027', saved: 'Saved Nov 15, 2026', soon: false }
}

describe('ClaudeAccountRowNotice', () => {
  const mounted: { renderer?: ReactTestRenderer } = {}
  afterEach(() => {
    act(() => mounted.renderer?.unmount())
    mounted.renderer = undefined
  })

  function texts(element: ReturnType<typeof createElement>): string[] {
    act(() => {
      mounted.renderer = create(element)
    })
    return mounted
      .renderer!.root.findAllByType('Text' as never)
      .map((node) => [node.props.children].flat().join(''))
  }

  it("shows a token account's check, term and saved date, then why its usage is unknown", () => {
    const shown = texts(
      createElement(ClaudeAccountRowNotice, {
        token: TOKEN,
        usageUnknown: 'Usage unknown: rate limited, retrying later.'
      })
    )

    expect(shown).toEqual([
      'Token rejected — run claude setup-token again',
      'Expires about Nov 15, 2027 ·',
      'Saved Nov 15, 2026',
      'Usage unknown: rate limited, retrying later.'
    ])
  })

  it('wraps the saved date onto a second line at narrow widths instead of cutting it', () => {
    texts(createElement(ClaudeAccountRowNotice, { token: TOKEN, usageUnknown: null }))
    const term = mounted
      .renderer!.root.findAllByType('Text' as never)
      .filter((node) => /^(Expires|Saved)/.test([node.props.children].flat().join('')))

    expect(term).toHaveLength(2)
    for (const node of term) {
      expect(node.props.numberOfLines).toBeUndefined()
      expect(Object.assign({}, ...[node.parent?.props.style].flat())).toMatchObject({
        flexDirection: 'row',
        flexWrap: 'wrap'
      })
    }
  })

  it('shows why usage is unknown for an account without a token', () => {
    expect(
      texts(
        createElement(ClaudeAccountRowNotice, {
          token: null,
          usageUnknown: 'Usage unknown: the host could not read it.'
        })
      )
    ).toEqual(['Usage unknown: the host could not read it.'])
  })

  it('draws the reason muted on a plain account, as on a token account and Home, not red', () => {
    texts(
      createElement(ClaudeAccountRowNotice, {
        token: null,
        usageUnknown: 'Usage unknown: rate limited, retrying later.'
      })
    )
    const [reason] = mounted.renderer!.root.findAllByType('Text' as never)
    expect(reason.props.style.color).toBe(colors.textSecondary)
  })

  it('draws nothing for a plain account with no error', () => {
    expect(
      texts(createElement(ClaudeAccountRowNotice, { token: null, usageUnknown: null }))
    ).toEqual([])
  })

  it("labels the token account with the desktop's badge", () => {
    expect(texts(createElement(ClaudeTokenBadge))).toEqual(['Token'])
  })
})

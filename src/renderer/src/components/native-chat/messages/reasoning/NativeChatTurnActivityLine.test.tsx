// @vitest-environment happy-dom

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import type { NativeChatLiveLine } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import { NativeChatTurnActivityLine } from './NativeChatTurnActivityLine'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const css = readFileSync(join(import.meta.dirname, '../../../../assets/main.css'), 'utf8')

const working: NativeChatLiveLine = {
  thinking: false,
  stopping: false,
  activityText: null,
  waitingFor: null,
  reasoning: null
}

/** The keyframes a class runs by its own top-level rule (reduced-motion and offscreen overrides are nested or compound). */
function animationOf(className: string): string | undefined {
  if (className === 'animate-spin') {
    return 'spin'
  }
  const escaped = className.replace(/[.*+?^${}()|[\]\\:]/g, '\\$&')
  const body = css.match(new RegExp(`(?:^|\\n)\\.${escaped}\\s*\\{([^}]*)\\}`))?.[1]
  const name = body?.match(/animation:\s*([\w-]+)/)?.[1]
  return name && name !== 'none' && css.includes(`@keyframes ${name}`) ? name : undefined
}

let cleanup: (() => void) | null = null
afterEach(() => {
  cleanup?.()
  cleanup = null
})

async function renderLine(line: NativeChatLiveLine): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(<NativeChatTurnActivityLine line={line} />)
  })
  cleanup = () => {
    act(() => root.unmount())
    container.remove()
  }
  return container
}

describe('NativeChatTurnActivityLine indicator', () => {
  // ORCA-1755: the spinner's class had no animation rule in main.css, so Working… sat frozen.
  it('rotates its icon with a keyframe animation main.css defines while the turn works', async () => {
    const container = await renderLine(working)
    expect(container.textContent).toContain('Working…')

    const frame = container.querySelector(
      '[data-native-chat-turn-activity] .motion-reduce\\:hidden'
    )
    expect(frame).not.toBeNull()
    const animations = [...frame!.classList].map(animationOf).filter(Boolean)
    expect(animations).toEqual(['agent-spinner-rotate'])
  })

  it('shows a distinct hourglass instead of a frozen spinner under reduced motion', async () => {
    const container = await renderLine(working)

    const reduced = container.querySelector(
      '[data-native-chat-turn-activity] svg.motion-safe\\:hidden'
    )
    expect(reduced?.classList.contains('lucide-hourglass')).toBe(true)
    // The rotating frame hides itself there, so a stilled spinner never shows.
    expect(
      container.querySelector('[data-native-chat-turn-activity] .loading-spinner')?.classList
    ).toContain('motion-reduce:hidden')
  })
})

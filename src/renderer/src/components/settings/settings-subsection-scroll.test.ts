// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest'
import { getSettingsScrollTarget, scrollSubsectionIntoView } from './settings-subsection-scroll'

function pane(target: string): HTMLElement {
  const container = document.createElement('div')
  container.innerHTML = target
  document.body.appendChild(container)
  return container
}

describe('scrollSubsectionIntoView', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('finds a target by its section attribute or its id', () => {
    const container = pane('<div data-settings-section="a"></div><div id="b"></div>')

    expect(getSettingsScrollTarget('a', container)?.dataset.settingsSection).toBe('a')
    expect(getSettingsScrollTarget('b', container)?.id).toBe('b')
  })

  // ORCA-1182: the Status colors deep link moves keyboard focus to the section it lands on.
  it('moves focus to a target that asks for it', () => {
    const container = pane('<div id="colors" tabindex="-1" data-settings-focus-on-open></div>')

    scrollSubsectionIntoView('colors', container)

    expect(document.activeElement?.id).toBe('colors')
  })

  it('leaves focus where it was for any other target', () => {
    const container = pane('<input id="search" /><div id="row" tabindex="-1"></div>')
    const search = container.querySelector<HTMLInputElement>('#search')
    search?.focus()

    scrollSubsectionIntoView('row', container)

    expect(document.activeElement).toBe(search)
  })
})

/**
 * One screen's duplicates, as a person reads them: the same action twice in one item, a disabled
 * control beside an enabled twin, a ticket id repeated in one item, and raw shell text (ORCA-1652).
 */

import type { Page } from '@stablyai/playwright-test'

export type DuplicateRule =
  | 'same action twice'
  | 'disabled with an enabled twin'
  | 'ticket id repeated'
  | 'raw command shown'

export type DuplicateFinding = { screen: string; rule: DuplicateRule; name: string; where: string }

export type ScreenScan = {
  findings: DuplicateFinding[]
  /** Visible controls read; zero means the screen's roots matched nothing, not a clean screen. */
  controls: number
  /** The same count per part of the screen (rail, left, right, menu, dialog, popover, tab strip, page, window). */
  controlsByPart: Record<string, number>
  /** Visible controls with no name at all: they cannot be compared, so they are listed. */
  unnamed: string[]
}

/** The panels a screen is made of; `window` reads the whole window, as a rail page fills it. */
export type ScreenRoots = 'panels' | 'window' | 'tab strip'

export const RAW_COMMAND_TEXT = [
  '$ORCA_GAME_CLI',
  '"$C"',
  "orca-dev'",
  ' --json',
  '2>&1',
  '| tail',
  'orchestration inbox --id'
] as const

/** Reads the screen as it is now, after parking the pointer so no stray tooltip counts. */
export async function scanScreen(
  page: Page,
  screen: string,
  roots: ScreenRoots = 'panels'
): Promise<ScreenScan> {
  // Why the middle of the window: the corner is the title bar's drag region, where Electron sends
  // the page no pointer events, so the row under the pointer never left and stayed lit.
  const size = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }))
  await page.mouse.move(Math.round(size.w / 2), Math.round(size.h / 2), { steps: 2 })
  // Why: a menu fades in, and a control still at opacity 0 reads as absent.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (one) => one.playState !== 'running' || one.effect?.getTiming().iterations === Infinity
      )
  )
  const raw = await page.evaluate(
    ({ roots, commands }) => {
      const CONTROLS =
        'button, a[href], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="tab"], [role="switch"], [role="option"], input[type="checkbox"]'
      const SCOPES =
        '[data-agent-home-member], [data-team-sidebar-agent], [data-team-inbox-item], [data-agent-home-waiting], article, li, [role="listitem"], [role="menuitem"]'
      // Inside a member's Home its own list rows (messages, subagents) do not split the Home.
      const MEMBER_HOME = '[data-agent-home][data-agent-home-role="member"]'
      // Why options only for actions: a worktree card's own controls are its own, but a ticket drawn on
      // two cards (a member's under its lead and on its own) is still one ticket shown twice.
      const ACTION_SCOPES = `${SCOPES}, [role="option"]`
      const STRONG_SCOPES =
        '[data-agent-home-member], [data-team-sidebar-agent], [data-team-inbox-item], [data-agent-home-waiting], article, [role="menuitem"]'
      const TOOLTIP = '[data-slot="tooltip-content"], [role="tooltip"]'
      const OVERLAYS =
        '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"], [data-radix-popper-content-wrapper]'
      const TICKET = /\b[A-Z][A-Z0-9]+-\d+\b/g

      const panelRoots = (): Element[] => [
        ...document.querySelectorAll(
          '[data-team-sidebar-rail], [data-worktree-sidebar-root], [data-right-sidebar-root]'
        )
      ]
      const overlays = (): Element[] =>
        [...document.querySelectorAll(OVERLAYS)].filter((node) => !node.closest(TOOLTIP))
      const picked =
        roots === 'window'
          ? [document.body]
          : roots === 'tab strip'
            ? [
                ...document.querySelectorAll('[data-native-file-drop-target="editor"]'),
                ...overlays()
              ]
            : [...panelRoots(), ...overlays()]
      const screenRoots = picked.filter(
        (root, index) =>
          !picked.some((other, at) => at !== index && other.contains(root) && other !== root)
      )

      const seen = (el: Element): boolean => {
        if (el.closest(TOOLTIP)) {
          return false
        }
        const box = el.getBoundingClientRect()
        return (
          box.width > 1 &&
          box.height > 1 &&
          (el as HTMLElement).checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        )
      }
      const fold = (text: string): string => text.replace(/\s+/g, ' ').trim().toLowerCase()
      const nameOf = (el: Element): string => {
        const labelledBy = el.getAttribute('aria-labelledby')
        if (labelledBy) {
          const text = labelledBy
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent ?? '')
            .join(' ')
          if (fold(text)) {
            return fold(text)
          }
        }
        return fold(
          el.getAttribute('aria-label') ||
            el.getAttribute('title') ||
            (el as HTMLElement).innerText ||
            ''
        )
      }
      // Why: two controls that open the same terminal are one action, whatever each is labelled.
      const actionOf = (el: Element): string =>
        el.hasAttribute('data-team-open-terminal')
          ? `open the terminal of ${el.getAttribute('data-team-open-terminal')}`
          : nameOf(el)
      const disabled = (el: Element): boolean =>
        (el as HTMLButtonElement).disabled === true ||
        el.getAttribute('aria-disabled') === 'true' ||
        el.hasAttribute('data-disabled')
      const ROOT_LABELS: [string, string][] = [
        ['[data-team-sidebar-rail]', 'rail'],
        ['[data-worktree-sidebar-root]', 'left'],
        ['[data-right-sidebar-root]', 'right'],
        ['[role="menu"]', 'menu'],
        ['[role="dialog"], [role="alertdialog"]', 'dialog'],
        ['[data-native-file-drop-target="editor"]', 'tab strip'],
        ['[data-radix-popper-content-wrapper]', 'popover'],
        // Why last: the main column holds the tab strip too; what is left in it is a rail page.
        ['[data-orca-main]', 'page']
      ]
      const rootLabel = (el: Element): string => {
        return ROOT_LABELS.find(([selector]) => el.closest(selector))?.[1] ?? 'window'
      }
      const tagOf = (el: Element): string => {
        const data = [...el.attributes].find(
          (attr) =>
            attr.name.startsWith('data-') &&
            !['data-state', 'data-slot', 'data-side', 'data-align', 'data-orientation'].includes(
              attr.name
            )
        )
        const role = el.getAttribute('role')
        const base = el.tagName.toLowerCase() + (role ? `[role=${role}]` : '')
        return data
          ? `${base}[${data.name}${data.value ? `=${data.value.slice(0, 40)}` : ''}]`
          : base
      }
      const describe = (el: Element): string => {
        const chain: string[] = [tagOf(el)]
        let node = el.parentElement
        while (node && chain.length < 3 && node !== document.body) {
          if (
            [...node.attributes].some(
              (attr) =>
                attr.name.startsWith('data-') &&
                attr.name !== 'data-state' &&
                attr.name !== 'data-slot'
            )
          ) {
            chain.unshift(tagOf(node))
          }
          node = node.parentElement
        }
        return `${rootLabel(el)} › ${chain.join(' › ')}`
      }
      // Why a menu item or an option starts above itself: it is a scope too, and its own scope would
      // hide a doubled entry.
      const scopeOf = (el: Element): Element | null =>
        (el.matches('[role^="menuitem"], [role="option"]') ? el.parentElement : el)?.closest(
          ACTION_SCOPES
        ) ?? null
      const ticketScopeOf = (el: Element): Element | null => {
        const home = el.closest(MEMBER_HOME)
        if (!home) {
          return el.closest(SCOPES)
        }
        const strong = el.closest(STRONG_SCOPES)
        return strong && home.contains(strong) ? strong : home
      }
      const scopeLabel = (scope: Element | null): string => (scope ? describe(scope) : 'the screen')

      const findings: { rule: DuplicateRule; name: string; where: string }[] = []
      const unnamed: string[] = []
      const controlSet = new Set<Element>()
      for (const root of screenRoots) {
        for (const el of root.querySelectorAll(CONTROLS)) {
          if (seen(el)) {
            controlSet.add(el)
          }
        }
      }
      const controls = [...controlSet].filter((el) => {
        // Why: inside role="img" a button is a picture of one (the Mobile page's phone), never an action.
        if (el.closest('[role="img"]')) {
          return false
        }
        const name = nameOf(el)
        if (!name) {
          unnamed.push(describe(el))
          return false
        }
        // Why: a control wrapped in another with the same name is one thing on screen.
        let up = el.parentElement?.closest(CONTROLS) ?? null
        while (up) {
          if (controlSet.has(up) && nameOf(up) === name) {
            return false
          }
          up = up.parentElement?.closest(CONTROLS) ?? null
        }
        return true
      })

      const byScope = new Map<Element | null, Map<string, Element[]>>()
      for (const el of controls) {
        const scope = scopeOf(el)
        const names = byScope.get(scope) ?? new Map<string, Element[]>()
        byScope.set(scope, names)
        const name = actionOf(el)
        names.set(name, [...(names.get(name) ?? []), el])
      }
      for (const [scope, names] of byScope) {
        for (const [name, els] of names) {
          if (els.length > 1) {
            findings.push({
              rule: 'same action twice',
              name,
              where: `${scopeLabel(scope)} :: ${els.map(describe).join(' | ')}`
            })
          }
        }
      }

      for (const el of controls.filter(disabled)) {
        const name = actionOf(el)
        const twin = controls.find(
          (other) => other !== el && !disabled(other) && actionOf(other) === name
        )
        if (twin) {
          findings.push({
            rule: 'disabled with an enabled twin',
            name,
            where: `disabled ${describe(el)} | enabled ${describe(twin)}`
          })
        }
      }

      const tickets = new Map<Element | null, Map<string, string[]>>()
      for (const root of screenRoots) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          const parent = text.parentElement
          const value = text.textContent ?? ''
          if (!parent || !TICKET.test(value) || parent.closest('script, style') || !seen(parent)) {
            continue
          }
          const range = document.createRange()
          range.selectNodeContents(text)
          const box = range.getBoundingClientRect()
          if (box.width <= 1 || box.height <= 1) {
            continue
          }
          const scope = ticketScopeOf(parent)
          const ids = tickets.get(scope) ?? new Map<string, string[]>()
          tickets.set(scope, ids)
          for (const id of value.match(TICKET) ?? []) {
            ids.set(id, [...(ids.get(id) ?? []), `${tagOf(parent)} "${fold(value).slice(0, 60)}"`])
          }
        }
      }
      for (const [scope, ids] of tickets) {
        for (const [id, places] of ids) {
          if (places.length > 1) {
            findings.push({
              rule: 'ticket id repeated',
              name: id,
              where: `${scopeLabel(scope)} :: ${places.join(' | ')}`
            })
          }
        }
      }

      for (const root of screenRoots) {
        const text = (root as HTMLElement).innerText ?? ''
        for (const command of commands) {
          const at = text.indexOf(command)
          if (at !== -1) {
            findings.push({
              rule: 'raw command shown',
              name: command,
              where: `${rootLabel(root)} :: "${text.slice(Math.max(0, at - 40), at + 40).replace(/\s+/g, ' ')}"`
            })
          }
        }
      }
      const controlsByPart: Record<string, number> = {}
      for (const el of controls) {
        controlsByPart[rootLabel(el)] = (controlsByPart[rootLabel(el)] ?? 0) + 1
      }
      return { findings, controls: controls.length, controlsByPart, unnamed }
    },
    { roots, commands: [...RAW_COMMAND_TEXT] }
  )
  return {
    findings: raw.findings.map((finding) => ({
      screen,
      rule: finding.rule,
      name: finding.name,
      where: finding.where
    })),
    controls: raw.controls,
    controlsByPart: raw.controlsByPart,
    unnamed: raw.unnamed
  }
}

// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GlobalSettings } from '../../../../shared/global-settings-types'
import { ProjectOrchestratorGameMergePolicySetting } from './OrchestratorGameMergePolicySetting'

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: toastError } }))

type GameSettings = Pick<GlobalSettings, 'orchestratorGame' | 'orchestratorGameProjects'>

const lines = (...rows: string[]): string => [...rows, ''].join('\n')
const OVER_LINES = lines(
  '# Team rules',
  'orchestratorGame:',
  '  orchestrator:',
  '    cap: 4 # two per host',
  '    mergePolicy:',
  '      approver: lead',
  '      ownerWaits: over-lines',
  '      overLines: 400 # repo rule'
)

let files: Record<string, string>
const fs = {
  readFile: vi.fn(async ({ filePath }: { filePath: string }) => {
    if (!(filePath in files)) {
      throw new Error('ENOENT')
    }
    return { content: files[filePath]!, isBinary: false }
  }),
  pathExists: vi.fn(async ({ filePath }: { filePath: string }) => filePath in files),
  createFile: vi.fn(async ({ filePath }: { filePath: string }) => {
    files[filePath] = ''
  }),
  writeFile: vi.fn(async ({ filePath, content }: { filePath: string; content: string }) => {
    files[filePath] = content
  })
}

beforeEach(() => {
  files = {}
  fs.writeFile.mockClear()
  toastError.mockClear()
  Object.assign(window, { api: { fs } })
})

const flush = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

async function render(settings: GameSettings = {} as GameSettings) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  act(() =>
    createRoot(container).render(
      <ProjectOrchestratorGameMergePolicySetting
        layers={{
          global: settings.orchestratorGame,
          local: settings.orchestratorGameProjects?.repo1
        }}
        rootPath="/repo"
        connectionId={undefined}
        isReachable
      />
    )
  )
  await flush()
  return container
}

const radio = (container: HTMLElement, group: string, name: string): HTMLElement => {
  const found = container
    .querySelector(`[role="radiogroup"][aria-label="${group}"]`)
    ?.querySelectorAll<HTMLElement>('[role="radio"]')
  const one = [...(found ?? [])].find((node) => node.textContent === name)
  expect(one, `${group}: ${name}`).toBeTruthy()
  return one!
}
const pick = async (container: HTMLElement, group: string, name: string): Promise<void> => {
  act(() => radio(container, group, name).click())
  await flush()
}
const sourceLine = (container: HTMLElement): string =>
  container.querySelector('[data-slot="game-row-source"]')?.textContent ?? ''
const linesInput = (container: HTMLElement): HTMLInputElement | null =>
  container.querySelector('input[aria-label="Line limit"]')
const typeLines = async (input: HTMLInputElement, value: string): Promise<void> => {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  await flush()
}

describe('Settings merge policy, written to orca.yaml', () => {
  it("shows orca.yaml's policy with its source, and edits only the key it changes", async () => {
    files['/repo/orca.yaml'] = OVER_LINES
    const container = await render()
    expect(radio(container, 'Approves', 'Lead').getAttribute('aria-checked')).toBe('true')
    expect(radio(container, 'Waits for you', 'Over a size').getAttribute('aria-checked')).toBe(
      'true'
    )
    expect(sourceLine(container)).toBe(
      'The lead approves; PRs over 400 lines wait for you · from orca.yaml'
    )
    await typeLines(linesInput(container)!, '250')
    expect(files['/repo/orca.yaml']).toBe(OVER_LINES.replace('overLines: 400', 'overLines: 250'))
    expect(sourceLine(container)).toContain('over 250 lines')
  })

  it('starts a policy in a missing file, then counts PRs by size from 400 lines', async () => {
    const container = await render()
    expect(sourceLine(container)).toBe('No merge policy · default')
    expect(container.querySelector('[aria-label="Waits for you"]')).toBeNull()
    await pick(container, 'Approves', 'Lead')
    expect(files['/repo/orca.yaml']).toBe(
      lines(
        'orchestratorGame:',
        '  orchestrator:',
        '    mergePolicy:',
        '      approver: lead',
        '      ownerWaits: none'
      )
    )
    await pick(container, 'Waits for you', 'Over a size')
    expect(files['/repo/orca.yaml']).toContain('ownerWaits: over-lines\n      overLines: 400\n')
    expect(linesInput(container)?.value).toBe('400')
  })

  it('keeps the waits when You approve, and Not set removes the whole policy', async () => {
    files['/repo/orca.yaml'] = OVER_LINES
    const container = await render()
    await pick(container, 'Approves', 'You')
    expect(files['/repo/orca.yaml']).toBe(OVER_LINES.replace('approver: lead', 'approver: owner'))
    expect(container.querySelector('[aria-label="Waits for you"]')).toBeNull()
    expect(sourceLine(container)).toBe('You approve every PR · from orca.yaml')
    await pick(container, 'Approves', 'Not set')
    expect(files['/repo/orca.yaml']).toBe(
      lines('# Team rules', 'orchestratorGame:', '  orchestrator:', '    cap: 4 # two per host')
    )
  })

  it('turns Auto review on and off in orca.yaml, kept when the waits change (ORCA-1520)', async () => {
    files['/repo/orca.yaml'] = OVER_LINES
    const container = await render()
    const autoReview = (): HTMLElement =>
      container.querySelector<HTMLElement>('[role="switch"][aria-label="Auto review"]')!
    expect(autoReview().getAttribute('aria-checked')).toBe('false')
    act(() => autoReview().click())
    await flush()
    expect(files['/repo/orca.yaml']).toBe(`${OVER_LINES}      autoReview: true\n`)
    expect(autoReview().getAttribute('aria-checked')).toBe('true')
    await pick(container, 'Waits for you', 'None')
    expect(files['/repo/orca.yaml']).toContain('ownerWaits: none\n      autoReview: true\n')
    act(() => autoReview().click())
    await flush()
    expect(files['/repo/orca.yaml']).not.toContain('autoReview')
    await pick(container, 'Approves', 'Not set')
    expect(container.querySelector('[role="switch"]')).toBeNull()
  })

  it('writes Independent review of risky PRs as orchestratorGame.secondReview, outside mergePolicy, off by default (ORCA-1615)', async () => {
    files['/repo/orca.yaml'] = OVER_LINES
    const container = await render()
    const toggle = (label: string): HTMLElement =>
      container.querySelector<HTMLElement>(`[role="switch"][aria-label="${label}"]`)!
    const second = 'Independent review of risky PRs'
    expect(toggle(second).getAttribute('aria-checked')).toBe('false')
    act(() => toggle('Auto review').click())
    await flush()
    act(() => toggle(second).click())
    await flush()
    const on = `${OVER_LINES}      autoReview: true\n  secondReview: true\n`
    expect(files['/repo/orca.yaml']).toBe(on)
    expect(toggle(second).getAttribute('aria-checked')).toBe('true')
    await pick(container, 'Waits for you', 'None')
    expect(files['/repo/orca.yaml']).toContain(
      'ownerWaits: none\n      autoReview: true\n  secondReview: true\n'
    )
    expect(toggle(second).getAttribute('aria-checked')).toBe('true')
    act(() => toggle(second).click())
    await flush()
    expect(files['/repo/orca.yaml']).not.toContain('secondReview')
    expect(toggle(second).getAttribute('aria-checked')).toBe('false')
  })

  it('refuses a line limit out of range and a file that changed since it was shown', async () => {
    files['/repo/orca.yaml'] = OVER_LINES
    const container = await render()
    await typeLines(linesInput(container)!, '0')
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'Enter a whole number from 1 to 100000.'
    )
    expect(fs.writeFile).not.toHaveBeenCalled()
    files['/repo/orca.yaml'] = `${OVER_LINES}# edited elsewhere\n`
    await pick(container, 'Approves', 'You')
    expect(toastError).toHaveBeenCalledWith(
      'orca.yaml changed since it was shown. Check it and try again.'
    )
    expect(fs.writeFile).not.toHaveBeenCalled()
  })

  it("names this machine's override as the source, and shows why orca.yaml's policy was dropped", async () => {
    files['/repo/orca.yaml'] = lines(
      'orchestratorGame:',
      '  orchestrator:',
      '    mergePolicy: { approver: boss }'
    )
    const container = await render({
      orchestratorGameProjects: {
        repo1: { orchestrator: { mergePolicy: { approver: 'owner', ownerWaits: 'none' } } }
      }
    } as GameSettings)
    expect(radio(container, 'Approves', 'Not set').getAttribute('aria-checked')).toBe('true')
    expect(sourceLine(container)).toContain('You approve every PR · this machine')
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'orchestratorGame.orchestrator.mergePolicy.approver must be lead or owner'
    )
  })
})

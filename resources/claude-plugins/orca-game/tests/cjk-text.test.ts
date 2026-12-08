// Runs under `claude plugin test`: a Raster refuses the whole frame over one wide character (ORCA-587),
// so names, steps, replies and Jev's lines in Japanese, Korean or Chinese must reach the terminal as Text.
import { describe, expect, mock } from 'claude-code/testing'
import { test } from './test-budget'
import type { Engine, Plugin } from 'claude-code/testing'
import type { On, RenderElement } from 'claude-code'

const VIEWPORT = { columns: 120, rows: 40, isFullscreen: true } as const

const ABOVE_PROMPT_PROPS = {
  hasSurvey: false,
  isCollapsed: false,
  isWorking: true,
  maxRows: 8,
  bodyColumns: 120,
  scroll: { offset: 0, bodyRows: 7 },
  view: {}
} as const

const TURN_END = { reason: 'answer', durationMs: 1, isAborted: false, turnId: 't1' } as const

type Script = {
  locale: string
  name: string
  ask: string
  step: string
  reply: string
  question: string
  stop: string
}

const SCRIPTS: readonly Script[] = [
  {
    locale: 'ja',
    name: '山田',
    ask: '索引を直して',
    step: 'テストを実行する',
    reply: '索引を直しました。',
    question: 'マージしますか？',
    stop: '停止: 強制プッシュ'
  },
  {
    locale: 'ko',
    name: '김민준',
    ask: '색인을 고쳐 주세요',
    step: '테스트 실행',
    reply: '색인을 고쳤습니다.',
    question: '병합할까요?',
    stop: '중지: 강제 푸시'
  },
  {
    locale: 'zh',
    name: '王伟',
    ask: '修复索引',
    step: '运行测试',
    reply: '索引已修复。',
    question: '要合并吗？',
    stop: '已停止：强制推送'
  }
]

const memberStateOf = (name: string) => ({
  config: {},
  sources: {},
  warnings: [],
  role: 'member',
  worktree: { id: 'wt-1', path: '/w', branch: 'b', displayName: `${name} · ORCA-587 表示` },
  agents: [],
  review: null,
  workItem: null
})

// Inline plugins close over nothing of this file, so Jev's advisor arrives through the env.
const JEV: Plugin = {
  name: 'orca-jev-mod-skills',
  register(on) {
    on('session.start', async ($, e, next) => {
      const raw = await $.env.get('TEST_ADVISOR')
      if (raw) {
        await $.state.set({ plugin: 'orca-jev-mod-skills', key: 'advisor' }, JSON.parse(raw))
      }
      return next(e)
    })
  }
}

const advisorOf = (stop: string) => ({
  version: 1,
  locale: 'en',
  line: 'jev',
  model: 'Opus 5.5',
  modelId: 'claude-opus-5-5',
  effort: 'high',
  subagents: [],
  ci: [],
  notices: [{ id: 'n1', level: 'block', text: stop, at: 1 }]
})

const start = async ($: Engine, on: On, script: Script) => {
  const clock = mock.clock(on)
  mock.env(on, {
    ORCA_GAME_CLI: '/opt/orca/bin/orca',
    ORCA_GAME_LOCALE: script.locale,
    ORCA_GAME_HUD: '1',
    TEST_ADVISOR: JSON.stringify(advisorOf(script.stop))
  })
  on('session.start', ($s, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/w' }))
  on('session.root', () => ({ value: '/w' }))
  on('session.id', () => ({ value: 's1' }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on(
    'ui.render',
    (_$, e) => ({ type: 'Text', props: {}, children: [`native ${e.component}`] }) as never
  )
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('tool.call', () => ({ result: {}, text: '' }) as never)
  on('process.run', () => ({
    value: {
      exitCode: 0,
      stdout: JSON.stringify({ id: 'x', ok: true, result: memberStateOf(script.name) }),
      stderr: '',
      isStdoutTruncated: false,
      isStderrTruncated: false
    }
  }))
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/w' })
  await clock.settle()
  return clock
}

type Element = { type?: string; children?: unknown; part?: { plugin?: string } }

const elementsOf = (one: unknown): Element[] => {
  if (typeof one !== 'object' || one === null) {
    return []
  }
  const element = one as Element
  const children = Array.isArray(element.children) ? element.children : []
  return [element, ...children.flatMap(elementsOf)]
}

const textsOf = (tree: RenderElement): string[] =>
  elementsOf(tree)
    .filter((element) => element.type === 'Text')
    .map((element) =>
      (Array.isArray(element.children) ? element.children : [])
        .filter((child): child is string => typeof child === 'string')
        .join('')
    )

const typesOf = (tree: RenderElement): string[] =>
  elementsOf(tree).flatMap((element) => (element.type === undefined ? [] : [element.type]))

// Why a CJK home: Orca's dispatch line names the brief by path, and the mod draws that path itself.
const briefPathOf = (script: Script) => `/Users/${script.name}/w/.orca/briefs/ctx_1.md`

const bashCall = (description: string) => ({
  tool: 'Bash',
  input: { command: 'pnpm test', description },
  isRunning: false,
  isErrored: false,
  isInterrupted: false
})

const MOD = 'orca-game'
// The mod leaves a plain prompt to Claude Code's own row.
const NATIVE = 'native'

type Drawn = { component: string; drawer: string; tree: RenderElement }

// Each surface the mod draws on, with the CJK it carries; any element but Box and Text could be a Raster.
const drawnSurfaces = async ($: Engine, script: Script, isWorking: boolean) => {
  const mounts = [
    ['AbovePrompt', { ...ABOVE_PROMPT_PROPS, isWorking }, MOD],
    ['ToolUse', { tool_use_id: 't1', ...bashCall(script.step) }, MOD],
    ['ToolResult', { tool_use_id: 't1', isErrored: false, isExpanded: false }, MOD],
    [
      'ToolGroup',
      {
        calls: [bashCall(script.step), bashCall(script.ask)],
        isActive: false,
        isExpanded: false
      },
      MOD
    ],
    ['TurnDuration', {}, MOD],
    ['Spinner', { word: script.ask, message: null, suffix: '…', mode: 'responding' }, MOD],
    [
      'AssistantMessage',
      { text: `${script.reply}\n\n${script.question}`, isFirstOfReply: true },
      MOD
    ],
    ['UserMessage', { text: script.ask, origin: { kind: 'human' }, isExpanded: false }, NATIVE],
    [
      'UserMessage',
      {
        text: `Read your Orca Lab brief at ${briefPathOf(script)} (task task_1) and follow it.`,
        origin: { kind: 'human' },
        isExpanded: false
      },
      MOD
    ],
    [
      'UserMessage',
      { text: script.ask, origin: { kind: 'task-notification' }, isExpanded: false },
      MOD
    ]
  ] as const
  const drawn: Drawn[] = []
  for (const [component, props, drawer] of mounts) {
    const ui = await $.ui.mount({
      plugin: 'orca-game',
      surface: 'terminal',
      component,
      viewport: VIEWPORT,
      props
    } as never)
    drawn.push({ component, drawer, tree: await ui.drawn() })
    await ui.unmount()
  }
  return drawn
}

const nonTextOf = (drawn: Drawn[]): string[] =>
  drawn.flatMap(({ component, tree }) =>
    typesOf(tree)
      .filter((type) => type !== 'Box' && type !== 'Text')
      .map((type) => `${component}: ${type}`)
  )

// Why the stamp: the engine refuses a tree whose Raster holds a wide character and draws the next tier
// in its place, so a Raster carrying CJK leaves no Raster to find, only a surface the mod no longer drew.
const notByModOf = (drawn: Drawn[]): string[] =>
  drawn
    .filter(
      ({ drawer, tree }) =>
        drawer === MOD && !elementsOf(tree).some((element) => element.part?.plugin === MOD)
    )
    .map(({ component }) => component)

const textOfSurface = (drawn: Drawn[], component: string) =>
  drawn.filter((one) => one.component === component).flatMap((one) => textsOf(one.tree))

describe('Japanese, Korean and Chinese text', () => {
  for (const script of SCRIPTS) {
    test(
      `in ${script.locale}, reaches every surface as Text and never a Raster`,
      { plugins: [JEV] },
      async ($, on) => {
        const clock = await start($, on, script)
        await $.turn.start({ text: script.ask, turnId: 't1' })
        await $.tool.call({ tool: 'Bash', command: 'pnpm test', description: script.step } as never)
        await clock.advance(4_000)
        const working = await drawnSurfaces($, script, true)
        await $.turn.complete({ ...TURN_END, answer: `${script.reply}\n\n${script.question}` })
        await clock.advance(1_000)
        const waiting = await drawnSurfaces($, script, false)

        expect(notByModOf([...working, ...waiting])).toEqual([])
        expect(nonTextOf([...working, ...waiting])).toEqual([])
        // Why each CJK string is found: a surface that drew none of it would pass the check above vacuously.
        const live = textOfSurface(working, 'AbovePrompt')
        expect(live).toContain(script.name)
        expect(live).toContain(` · ${script.step}`)
        expect(live).toContain(`Jev · ✖ ${script.stop}`)
        expect(textOfSurface(waiting, 'AbovePrompt')).toContain(` · ${script.question}`)
        expect(textOfSurface(working, 'ToolUse')).toContain(`▸ ${script.step}`)
        expect(
          textOfSurface(waiting, 'AssistantMessage').some((one) => one.includes(script.name))
        ).toBe(true)
        expect(textOfSurface(waiting, 'AssistantMessage')).toContain('native AssistantMessage')
        expect(textOfSurface(waiting, 'UserMessage')).toContain(briefPathOf(script))
      }
    )
  }
})

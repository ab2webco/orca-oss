// The agent terminal's colours: the person's status colours, which default to V30 in dark and the
// panel's light tokens (main.css) in light.

export type TerminalAppearance = 'dark' | 'light'

const STATUS_TONES = ['attention', 'warning', 'info', 'success', 'idle'] as const

export type StatusTone = (typeof STATUS_TONES)[number]

/** Orca's resolved status colours per look, as Settings → Appearance → Status colors sets them. */
export type TerminalStatusColors = Partial<
  Record<TerminalAppearance, Partial<Record<StatusTone, string>>>
>

export type TerminalPalette = {
  /** A heading's name and phase. */
  head: string
  /** A heading's time, a tool line, and the live line's verb, timer and step. */
  dim: string
  /** A heading's rule: `head` at .28 over the pane. */
  rule: string
  /** A question heading: Needs you tinted toward `head`. */
  ask: string
  askRule: string
  /** The live line while working, while it waits on the person, and once its turn is done. */
  working: string
  waiting: string
  done: string
  /** Jev's failure and warning lines. */
  failure: string
  warn: string
}

// Mirrors STATUS_COLOR_DEFAULTS in src/shared/status-colors.ts, which the mod cannot import.
const STATUS_DEFAULTS: Readonly<Record<TerminalAppearance, Record<StatusTone, string>>> = {
  light: {
    attention: '#e40014',
    warning: '#b45309',
    info: '#0369a1',
    success: '#15803d',
    idle: '#737373'
  },
  dark: {
    attention: '#ff6568',
    warning: '#f5b342',
    info: '#4fc3f7',
    success: '#34d399',
    idle: '#a1a1a1'
  }
}

// Why a share per look: main.css's --agent-question-text, 45% status over white in dark, 80% over black in light.
const LOOKS = {
  dark: { pane: '#23272f', head: '#e6e8ec', dim: '#8b93a1', tint: 0.45 },
  light: { pane: '#ffffff', head: '#0a0a0a', dim: '#737373', tint: 0.8 }
} as const

// Why: V30 drew done and the question heading softer than its marks; the default colours keep them.
const V30_DARK = { success: '#8fce8f', askOfAttention: '#ffb7b8' }

const RULE_ALPHA = 0.28
const HEX_COLOR = /^#[0-9a-f]{6}$/i

const channelsOf = (hex: string): number[] =>
  [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16))

/** `color` at `alpha` over `under`, as CSS draws a translucent 1 px line. */
export const blendOver = (color: string, alpha: number, under: string): string => {
  const top = channelsOf(color)
  const bottom = channelsOf(under)
  return `#${top
    .map((one, at) =>
      Math.round(one * alpha + (bottom[at] ?? 0) * (1 - alpha))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`
}

/** The palette for one look from the person's status colours; a missing tone takes its default. */
export const terminalPaletteOf = (
  look: TerminalAppearance,
  colors: TerminalStatusColors = {}
): TerminalPalette => {
  const { pane, head, dim, tint } = LOOKS[look]
  const status = { ...STATUS_DEFAULTS[look], ...colors[look] }
  const isDefault = (tone: StatusTone) => status[tone] === STATUS_DEFAULTS[look][tone]
  const isV30 = (tone: StatusTone) => look === 'dark' && isDefault(tone)
  const ask = isV30('attention') ? V30_DARK.askOfAttention : blendOver(status.attention, tint, head)
  return {
    head,
    dim,
    rule: blendOver(head, RULE_ALPHA, pane),
    ask,
    askRule: blendOver(ask, RULE_ALPHA, pane),
    working: status.info,
    waiting: status.attention,
    done: isV30('success') ? V30_DARK.success : status.success,
    failure: status.attention,
    warn: status.warning
  }
}

/** Only `#rrggbb` tones of known looks; absent when Orca sent none, as an older Orca does. */
export const terminalStatusColorsOf = (value: unknown): { statusColors?: TerminalStatusColors } => {
  if (!value || typeof value !== 'object') {
    return {}
  }
  const colors: TerminalStatusColors = {}
  for (const look of ['dark', 'light'] as const) {
    const sent = (value as Record<string, unknown>)[look]
    if (!sent || typeof sent !== 'object') {
      continue
    }
    const tones = STATUS_TONES.flatMap((tone) => {
      const color = (sent as Record<string, unknown>)[tone]
      return typeof color === 'string' && HEX_COLOR.test(color) ? [[tone, color.toLowerCase()]] : []
    })
    if (tones.length > 0) {
      colors[look] = Object.fromEntries(tones)
    }
  }
  return Object.keys(colors).length > 0 ? { statusColors: colors } : {}
}

let appearance: TerminalAppearance = 'dark'
let statusColors: TerminalStatusColors = {}
let palette = terminalPaletteOf(appearance, statusColors)

/** Follows Orca's look; true when it changed, so the caller redraws. */
export const setTerminalAppearance = (next: TerminalAppearance): boolean => {
  const isChanged = next !== appearance
  appearance = next
  palette = terminalPaletteOf(appearance, statusColors)
  return isChanged
}

/** Follows the person's status colours; true when the drawn palette changed, so the caller redraws. */
export const setTerminalStatusColors = (next: TerminalStatusColors): boolean => {
  const before = JSON.stringify(palette)
  statusColors = next
  palette = terminalPaletteOf(appearance, statusColors)
  return JSON.stringify(palette) !== before
}

export const terminalPalette = (): TerminalPalette => palette

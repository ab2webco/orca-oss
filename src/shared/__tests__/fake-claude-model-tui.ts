import { readFileSync, writeFileSync } from 'node:fs'

/**
 * Claude Code's TUI as far as a model switch goes, measured on 2.1.250, 2.1.325 and 2.1.346:
 * a typed `/model X` or `/effort X`, Enter in the picker or a row's digit saves the pick to the
 * account's settings.json; the picker's `s` switches this session only (ORCA-1719).
 */
export class FakeClaude {
  readonly rows = ['Default (recommended)', 'Opus', 'Fable', 'Sonnet', 'Haiku']
  session = { model: 'Opus', effort: 'medium' }
  picker: { cursor: number; effort: number } | null = null
  line = ''
  /** Mid-turn: a submitted line waits in `queued` and Esc ends the turn, counted in `interrupts`. */
  busy = false
  queued: string[] = []
  interrupts = 0
  private readonly efforts = ['Low', 'Medium', 'High', 'xHigh', 'Max']
  private readonly watchers = new Set<(data: string) => void>()

  constructor(
    readonly settingsPath: string,
    readonly hasSessionKey = true,
    /** The pane's width; the key hint wraps at it, as Claude's does on the phone's 50 columns. */
    readonly columns = 200
  ) {}

  watch(watcher: (data: string) => void): () => void {
    this.watchers.add(watcher)
    return () => this.watchers.delete(watcher)
  }

  input(raw: string): void {
    if (this.picker) {
      this.pickerKey(raw)
      return
    }
    for (const char of raw) {
      if (char === '\r') {
        this.submit(this.line.trim())
        this.line = ''
      } else if (char === '\u001b') {
        this.interrupts += this.busy ? 1 : 0
        this.busy = false
      } else if (char === '\u007f') {
        this.line = this.line.slice(0, -1)
      } else {
        this.line += char
      }
    }
  }

  screen(): string {
    const prompt = `❯ ${this.line}`
    if (!this.picker) {
      return `${prompt}\n`
    }
    const rows = this.rows.map((label, index) => {
      const mark = label === this.session.model ? ' ✔' : ''
      return `  ${index === this.picker?.cursor ? '❯' : ' '} ${index + 1}. ${label}${mark}   ${label} 5.5 · a model`
    })
    const hint = this.hasSessionKey
      ? '↑/↓ to navigate · s to use this session only · enter to save · esc to cancel'
      : 'Enter to confirm · Esc to exit'
    return [
      '❯ /model',
      '─'.repeat(40),
      '  Select model',
      '  Your pick is the default for new sessions.',
      ...rows,
      `  ◐ ${this.efforts[this.picker.effort]} effort ←/→ to adjust`,
      ...this.wrap(hint).map((line) => `  ${line}`)
    ].join('\n')
  }

  private wrap(text: string): string[] {
    const lines: string[] = []
    for (const word of text.split(' ')) {
      const last = lines.at(-1)
      if (last !== undefined && last.length + word.length + 3 <= this.columns) {
        lines[lines.length - 1] = `${last} ${word}`
      } else {
        lines.push(word)
      }
    }
    return lines
  }

  private submit(text: string): void {
    if (this.busy) {
      this.queued.push(text)
      return
    }
    const [command, value] = text.split(/\s+/)
    if (command === '/model' && !value) {
      const current = this.rows.indexOf(this.session.model)
      this.picker = {
        cursor: Math.max(0, current),
        effort: this.efforts.findIndex((e) => e.toLowerCase() === this.session.effort)
      }
    } else if (command === '/model') {
      const label = this.rows.find((row) => row.toLowerCase() === value) ?? value
      this.save({ model: value })
      this.close(
        { ...this.session, model: label },
        `Set model to ${label} 5.5 and saved as your default`
      )
    } else if (command === '/effort') {
      this.save({ effortLevel: value })
      this.close(
        { ...this.session, effort: value },
        `Set effort level to ${value} (saved as your default)`
      )
    }
  }

  private pickerKey(raw: string): void {
    const picker = this.picker!
    const label = this.rows[picker.cursor]
    const effort = this.efforts[picker.effort].toLowerCase()
    if (raw === '\u001b[B' || raw === '\u001b[A') {
      const move = raw === '\u001b[B' ? 1 : -1
      picker.cursor = Math.min(this.rows.length - 1, Math.max(0, picker.cursor + move))
    } else if (raw === '\u001b[C' || raw === '\u001b[D') {
      const move = raw === '\u001b[C' ? 1 : -1
      picker.effort = Math.min(this.efforts.length - 1, Math.max(0, picker.effort + move))
    } else if (raw === 's' && this.hasSessionKey) {
      this.close({ model: label, effort }, `Set model to ${label} 5.5 for this session only`)
    } else if (raw === '\r' || /^[1-9]$/.test(raw)) {
      this.save({ model: label.toLowerCase(), effortLevel: effort })
      this.close({ model: label, effort }, `Set model to ${label} 5.5 and saved as your default`)
    } else if (raw === '\u001b') {
      this.close(this.session, `Kept model as ${this.session.model}`)
    }
  }

  private close(session: { model: string; effort: string }, echo: string): void {
    this.picker = null
    this.session = session
    for (const watcher of this.watchers) {
      watcher(`\r\n  ⎿  ${echo}\r\n`)
    }
  }

  private save(fields: Record<string, string>): void {
    const saved = JSON.parse(readFileSync(this.settingsPath, 'utf8')) as Record<string, string>
    writeFileSync(this.settingsPath, JSON.stringify({ ...saved, ...fields }))
  }
}

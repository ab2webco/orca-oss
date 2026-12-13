// Upstream's scripted fake `codex app-server`, unchanged, behind a proxy that gives its one model
// the reasoning efforts a real account lists and records each turn/start's model and effort.
// Why a proxy: the fake is a verbatim upstream file, and its model/list lists no efforts.
import { spawn } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const [scriptedCli, ...args] = process.argv.slice(2)
const turnsPath = process.env.ORCA_CODEX_E2E_TURNS_PATH
const EFFORTS = ['low', 'medium', 'high'].map((reasoningEffort) => ({
  reasoningEffort,
  description: `${reasoningEffort} effort`
}))

const child = spawn(process.execPath, [scriptedCli, ...args], {
  stdio: ['pipe', 'pipe', 'inherit']
})
const modelListIds = new Set()

createInterface({ input: process.stdin }).on('line', (line) => {
  try {
    const frame = JSON.parse(line)
    if (frame.method === 'model/list') {
      modelListIds.add(frame.id)
    }
    if (frame.method === 'turn/start' && turnsPath) {
      const { model, effort } = frame.params ?? {}
      appendFileSync(turnsPath, `${JSON.stringify({ model, effort })}\n`)
    }
  } catch {
    // Not JSON: pass it through untouched.
  }
  child.stdin.write(`${line}\n`)
})
process.stdin.on('end', () => child.stdin.end())

createInterface({ input: child.stdout }).on('line', (line) => {
  let out = line
  try {
    const frame = JSON.parse(line)
    if (modelListIds.has(frame.id) && Array.isArray(frame.result?.data)) {
      modelListIds.delete(frame.id)
      for (const row of frame.result.data) {
        row.supportedReasoningEfforts = EFFORTS
        row.defaultReasoningEffort = 'medium'
      }
      out = JSON.stringify(frame)
    }
  } catch {
    // Not JSON: pass it through untouched.
  }
  process.stdout.write(`${out}\n`)
})
child.on('exit', (code) => process.exit(code ?? 0))

import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'

export type CompatCommandResult = { stdout: string; stderr: string }

export type CompatCommandOptions = {
  cwd?: string
  env?: NodeJS.ProcessEnv
  deadlineMs: number
  /** Asked once the deadline passes, before the child is killed, for state the child alone
   * cannot show, such as its container's status. */
  describeStuckState?: () => Promise<string>
  /** How long the child may take to exit after SIGQUIT before it is killed outright. */
  quitGraceMs?: number
}

const MAX_BUFFER = 2 * 1024 * 1024
// Why a head as well: a Go dump starts with the main goroutine, which names the pending request (ORCA-1589).
const OUTPUT_HEAD_CHARS = 12000
const OUTPUT_TAIL_CHARS = 6000

/**
 * Runs a command like execFile, but rejects once `deadlineMs` passes with the child's state
 * (still running or exited with open pipes, /proc state, partial output) instead of waiting
 * for the caller's test timeout. SIGQUIT comes first so a Go child such as the docker CLI
 * prints where each goroutine waits before it is killed (ORCA-1589).
 */
export function runCompatCommand(
  file: string,
  args: string[],
  options: CompatCommandOptions
): Promise<CompatCommandResult> {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now()
    let exit: { code: number | null; signal: NodeJS.Signals | null } | undefined
    let stdout = ''
    let stderr = ''
    let timedOut = false

    const child = execFile(
      file,
      args,
      { cwd: options.cwd, env: options.env, maxBuffer: MAX_BUFFER },
      (error, out, err) => {
        if (timedOut) {
          return
        }
        clearTimeout(deadline)
        if (error) {
          // Same shape promisify(execFile) gives, which the fallback recognizers read.
          reject(Object.assign(error, { stdout: out, stderr: err }))
          return
        }
        resolve({ stdout: out, stderr: err })
      }
    )
    child.on('exit', (code, signal) => {
      exit = { code, signal }
    })
    child.stdout?.on('data', (chunk: string | Buffer) => {
      stdout += chunk.toString()
    })
    child.stderr?.on('data', (chunk: string | Buffer) => {
      stderr += chunk.toString()
    })

    const deadline = setTimeout(() => {
      timedOut = true
      void describeAndKill().then(reject, reject)
    }, options.deadlineMs)

    async function describeAndKill(): Promise<Error> {
      const elapsedMs = Date.now() - startedAt
      const processState = exit
        ? `exited (code ${exit.code}, signal ${exit.signal}) but its stdout/stderr stayed open`
        : `still running${await readProcState(child.pid)}`
      const extraState = options.describeStuckState
        ? await options
            .describeStuckState()
            .catch((error: unknown) => `unavailable: ${String(error)}`)
        : undefined

      const stderrBeforeQuit = stderr.length
      if (!exit) {
        child.kill('SIGQUIT')
        await waitForExit(options.quitGraceMs ?? 2000)
      }
      if (!exit) {
        child.kill('SIGKILL')
        await waitForExit(1000)
      }
      child.stdout?.destroy()
      child.stderr?.destroy()

      const lines = [
        `${file} ${args.join(' ')} did not finish within ${options.deadlineMs} ms (elapsed ${elapsedMs} ms).`,
        `pid ${child.pid}: ${processState}.`,
        ...(extraState ? [`state: ${extraState}`] : []),
        `stdout before the deadline (${stdout.length} chars): ${excerpt(stdout) || '<empty>'}`,
        `stderr before the deadline: ${excerpt(stderr.slice(0, stderrBeforeQuit)) || '<empty>'}`,
        `stderr after SIGQUIT: ${excerpt(stderr.slice(stderrBeforeQuit)) || '<empty>'}`,
        `after kill: ${exit ? `exited (code ${exit.code}, signal ${exit.signal})` : 'still alive'}`
      ]
      return new Error(lines.join('\n'))
    }

    function waitForExit(ms: number): Promise<void> {
      if (exit) {
        return Promise.resolve()
      }
      return new Promise((done) => {
        const timer = setTimeout(done, ms)
        child.once('exit', () => {
          clearTimeout(timer)
          done()
        })
      })
    }
  })
}

async function readProcState(pid: number | undefined): Promise<string> {
  if (pid === undefined || process.platform !== 'linux') {
    return ''
  }
  try {
    const status = await readFile(`/proc/${pid}/status`, 'utf8')
    const state = status.match(/^State:\s*(.+)$/m)?.[1] ?? 'unknown'
    const wchan = await readFile(`/proc/${pid}/wchan`, 'utf8').catch(() => '?')
    return ` (proc state ${state}, wchan ${wchan || '0'})`
  } catch {
    return ' (no /proc entry)'
  }
}

function excerpt(text: string): string {
  if (text.length <= OUTPUT_HEAD_CHARS + OUTPUT_TAIL_CHARS) {
    return text
  }
  const omitted = text.length - OUTPUT_HEAD_CHARS - OUTPUT_TAIL_CHARS
  return `${text.slice(0, OUTPUT_HEAD_CHARS)}\n… ${omitted} chars omitted …\n${text.slice(-OUTPUT_TAIL_CHARS)}`
}

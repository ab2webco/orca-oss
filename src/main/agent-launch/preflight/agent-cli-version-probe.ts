// Ours at upstream's path: only the version read the agent CLI update needs. Upstream's launch gate
// (minimum versions, structured-session resolution) belongs to the chat port and is not carried here.

import { parseCliVersion } from '../../../shared/app-lifecycle/identity/app-version'
import { runProcess } from '../../agent-cli-update/agent-cli-run-process'

export type AgentCliVersionInput = {
  program: string
  cwd: string
  env: Record<string, string>
  prefixArgs?: readonly string[]
  timeoutMs?: number
}

function warnRefused(program: string, why: string, output = ''): void {
  const said = output.trim().replace(/\s+/g, ' ').slice(0, 200)
  console.warn(`[agent-cli-version] ${program} --version: ${why}${said ? `: ${said}` : ''}`)
}

export async function readAgentCliVersion(
  input: AgentCliVersionInput,
  parseVersion: typeof parseCliVersion = parseCliVersion
): Promise<{ version: string | null; started?: false }> {
  const { prefixArgs = [], timeoutMs = 5_000, ...launch } = input
  let result
  try {
    result = await runProcess({
      ...launch,
      args: [...prefixArgs, '--version'],
      terminationBarrier: true,
      timeoutMs,
      maxOutputBytes: 4_096
    })
  } catch (error) {
    warnRefused(input.program, `did not start (${String(error)})`)
    return { version: null, started: false }
  }
  const output = `${result.stdout}\n${result.stderr}`
  if (result.timedOut || result.code !== 0) {
    warnRefused(
      input.program,
      result.timedOut ? 'timed out' : `exited ${result.code ?? result.signal}`,
      output
    )
    return { version: null }
  }
  const version = parseVersion(output)
  if (version === null) {
    warnRefused(input.program, 'printed no version', output)
  }
  return { version }
}

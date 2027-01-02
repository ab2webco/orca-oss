import { describe, expect, it } from 'vitest'
import { runCompatCommand } from './git-compat-command-runner'

const node = process.execPath

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('runCompatCommand', () => {
  it('resolves like execFile when the child finishes', async () => {
    await expect(
      runCompatCommand(node, ['-e', 'process.stdout.write("ok")'], { deadlineMs: 10_000 })
    ).resolves.toEqual({ stdout: 'ok', stderr: '' })
  })

  it('rejects with the exit code and stderr execFile reports', async () => {
    const error = await runCompatCommand(
      node,
      ['-e', 'process.stderr.write("bad option"); process.exit(129)'],
      { deadlineMs: 10_000 }
    ).catch((caught: unknown) => caught)

    expect(error).toMatchObject({ code: 129, stderr: 'bad option' })
  })

  it('fails at the deadline with the state of a child that never exits, then kills it', async () => {
    const startedAt = Date.now()
    const error = await runCompatCommand(
      node,
      ['-e', 'process.stdout.write("partial"); setInterval(() => {}, 1000)'],
      {
        deadlineMs: 500,
        quitGraceMs: 500,
        describeStuckState: async () => 'container running, exit 0'
      }
    ).catch((caught: unknown) => caught)

    expect(Date.now() - startedAt).toBeLessThan(5000)
    expect(error).toBeInstanceOf(Error)
    const message = (error as Error).message
    expect(message).toContain('did not finish within 500 ms')
    expect(message).toMatch(/pid (\d+): still running/)
    expect(message).toContain('state: container running, exit 0')
    expect(message).toContain('stdout before the deadline (7 chars): partial')
    expect(message).toMatch(/after kill: exited/)
    const pid = Number(message.match(/pid (\d+)/)![1])
    expect(isAlive(pid)).toBe(false)
  })

  // Why not Windows: there SIGQUIT terminates the child without running its handler.
  it.skipIf(process.platform === 'win32')(
    'keeps both the start and the end of a long dump printed on SIGQUIT',
    async () => {
      // Like a Go goroutine dump: the main goroutine with the pending request comes first.
      const script = [
        'process.on("SIGQUIT", () => {',
        '  const dump = "goroutine 1 [select]: pending request\\n" + "x".repeat(50000) + "\\nlast goroutine"',
        '  process.stderr.write(dump, () => process.exit(2))',
        '})',
        'process.stdout.write("ready")',
        'setInterval(() => {}, 1000)'
      ].join('\n')
      const error = await runCompatCommand(node, ['-e', script], {
        deadlineMs: 1000,
        quitGraceMs: 2000
      }).catch((caught: unknown) => caught)

      const message = (error as Error).message
      const afterQuit = message.slice(message.indexOf('stderr after SIGQUIT: '))
      expect(afterQuit).toContain('goroutine 1 [select]: pending request')
      expect(afterQuit).toContain('last goroutine')
      expect(afterQuit).toMatch(/chars omitted/)
      expect(message.length).toBeLessThan(25_000)
    }
  )

  it('names a child that exited while something else holds its output pipes', async () => {
    // The child starts a grandchild that inherits stdout, reports its pid, and exits at once.
    const script = [
      'const { spawn } = require("node:child_process")',
      'const g = spawn(process.execPath, ["-e", "setTimeout(() => {}, 20000)"], { stdio: "inherit" })',
      'process.stderr.write(String(g.pid))',
      'g.unref()'
    ].join(';')
    let grandchild = 0
    try {
      const error = await runCompatCommand(node, ['-e', script], { deadlineMs: 1500 }).catch(
        (caught: unknown) => caught
      )
      const message = (error as Error).message
      grandchild = Number(message.match(/stderr before the deadline: (\d+)/)?.[1] ?? 0)

      expect(message).toMatch(/exited \(code 0, signal null\) but its stdout\/stderr stayed open/)
      expect(grandchild).toBeGreaterThan(0)
    } finally {
      if (grandchild && isAlive(grandchild)) {
        process.kill(grandchild, 'SIGKILL')
      }
    }
  })
})

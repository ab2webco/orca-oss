/**
 * ORCA-980: under StrictHostKeyChecking ask, a host with no known_hosts entry is not trusted until
 * the person accepts its fingerprint. A real unprivileged sshd on a random port is the remote, and
 * its debug log proves no authentication request arrived before the person said yes.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import type { Page, TestInfo } from '@stablyai/playwright-test'
import { expect, test } from './helpers/orca-app'
import { waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'

const SSHD = '/usr/sbin/sshd'
const DIALOG = '[data-testid="ssh-host-key-dialog"]'

type LocalSshd = { dir: string; port: number; fingerprint: string; process: ChildProcess }
type ProbeResult = { success: boolean; error?: string; state?: { status: string } }
type ProbeWindow = { __hostKeyProbe?: ProbeResult | null }

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() => resolve(typeof address === 'object' && address ? address.port : 0))
    })
  })
}

async function startSshd(): Promise<LocalSshd> {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-sshd-'))
  const keygen = (file: string): void => {
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', path.join(dir, file)])
  }
  keygen('host_key')
  keygen('user_key')
  writeFileSync(path.join(dir, 'authorized_keys'), readFileSync(path.join(dir, 'user_key.pub')), {
    mode: 0o600
  })
  const port = await freePort()
  writeFileSync(
    path.join(dir, 'sshd_config'),
    [
      `Port ${port}`,
      'ListenAddress 127.0.0.1',
      `HostKey ${path.join(dir, 'host_key')}`,
      `AuthorizedKeysFile ${path.join(dir, 'authorized_keys')}`,
      `PidFile ${path.join(dir, 'sshd.pid')}`,
      'UsePAM no',
      'StrictModes no',
      'PasswordAuthentication no',
      'KbdInteractiveAuthentication no',
      'LogLevel DEBUG1'
    ].join('\n')
  )
  const listing = execFileSync('ssh-keygen', ['-l', '-E', 'sha256', '-f', 'host_key.pub'], {
    cwd: dir,
    encoding: 'utf8'
  })
  const fingerprint = listing.split(' ')[1]
  const child = spawn(
    SSHD,
    ['-D', '-e', '-E', path.join(dir, 'sshd.log'), '-f', path.join(dir, 'sshd_config')],
    {
      stdio: 'ignore'
    }
  )
  await expect
    .poll(
      () =>
        new Promise<boolean>((resolve) => {
          const socket = net.connect(port, '127.0.0.1', () => {
            socket.destroy()
            resolve(true)
          })
          socket.once('error', () => resolve(false))
        }),
      { timeout: 10_000 }
    )
    .toBe(true)
  return { dir, port, fingerprint, process: child }
}

function sshdLog(sshd: LocalSshd): string {
  const file = path.join(sshd.dir, 'sshd.log')
  return existsSync(file) ? readFileSync(file, 'utf8') : ''
}

/** Starts the Settings "Test connection" probe without awaiting it inside evaluate (ORCA-895). */
async function startProbe(page: Page, targetId: string): Promise<void> {
  await page.evaluate((id) => {
    const probeWindow = window as unknown as ProbeWindow
    probeWindow.__hostKeyProbe = null
    void window.api.ssh
      .testConnection({ targetId: id })
      .then((result) => {
        probeWindow.__hostKeyProbe = result as ProbeResult
      })
      .catch((err: unknown) => {
        probeWindow.__hostKeyProbe = { success: false, error: String(err) }
      })
  }, targetId)
}

async function probeResult(page: Page): Promise<ProbeResult> {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as ProbeWindow).__hostKeyProbe ?? null), {
      timeout: 30_000
    })
    .not.toBeNull()
  return page.evaluate(() => (window as unknown as ProbeWindow).__hostKeyProbe!)
}

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(() =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

async function capture(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  )
  await page.screenshot({ path: testInfo.outputPath(`${name}-window.png`) })
  await page.locator(DIALOG).screenshot({ path: testInfo.outputPath(`${name}-dialog.png`) })
}

test.describe('SSH first-contact host key prompt', () => {
  test.skip(
    process.platform === 'win32' || !existsSync(SSHD),
    'Needs an OpenSSH sshd binary to run an unprivileged local server.'
  )

  let sshd: LocalSshd | null = null

  test.afterEach(() => {
    sshd?.process.kill()
    if (sshd) {
      rmSync(sshd.dir, { recursive: true, force: true })
    }
    sshd = null
  })

  test('asks before trusting an unknown host key, refuses on Cancel and connects only after accept', async ({
    orcaPage
  }, testInfo) => {
    await waitForSessionReady(orcaPage)
    const server = await startSshd()
    sshd = server

    const targetId = await orcaPage.evaluate(
      async ({ port, identityFile, username }) => {
        const { target } = await window.api.ssh.addTarget({
          target: { label: 'Build box', host: '127.0.0.1', port, username, identityFile }
        })
        const store = window.__store!
        const labels = new Map(store.getState().sshTargetLabels)
        labels.set(target.id, target.label)
        store.setState({ sshTargetLabels: labels })
        return target.id
      },
      {
        port: server.port,
        identityFile: path.join(server.dir, 'user_key'),
        username: os.userInfo().username
      }
    )

    await startProbe(orcaPage, targetId)
    const dialog = orcaPage.locator(DIALOG)
    await expect(dialog).toBeVisible({ timeout: 20_000 })
    await expect(dialog).toContainText(server.fingerprint)
    await expect(dialog).toContainText(`127.0.0.1:${server.port}`)
    await expect(dialog).toContainText('ssh-ed25519')
    await expect(dialog).toContainText("Orca has no record of Build box's host key.")
    await expect
      .poll(() => orcaPage.evaluate(() => document.activeElement?.textContent ?? ''))
      .toBe('Cancel')
    expect(sshdLog(server), 'a credential reached sshd before the prompt was answered').not.toMatch(
      /userauth-request/
    )

    for (const theme of ['light', 'dark'] as const) {
      await setTheme(orcaPage, theme)
      await capture(orcaPage, testInfo, `host-key-prompt-${theme}`)
    }

    await dialog.getByRole('button', { name: 'Cancel' }).click()
    const refused = await probeResult(orcaPage)
    expect(refused.success).toBe(false)
    expect(refused.error).toMatch(/Host key verification failed for 127\.0\.0\.1/)
    await expect(dialog).toBeHidden()
    expect(sshdLog(server), 'a refused key still reached authentication').not.toMatch(
      /userauth-request/
    )

    await startProbe(orcaPage, targetId)
    await expect(dialog).toBeVisible({ timeout: 20_000 })
    await dialog.getByRole('button', { name: 'Trust and connect' }).click()
    const accepted = await probeResult(orcaPage)
    expect(accepted, JSON.stringify(accepted)).toMatchObject({ success: true })
    expect(sshdLog(server)).toMatch(/Accepted publickey for /)

    // The accepted key is now in Orca's store, so the next contact connects without a prompt.
    await startProbe(orcaPage, targetId)
    const remembered = await probeResult(orcaPage)
    expect(remembered, JSON.stringify(remembered)).toMatchObject({ success: true })
    await expect(dialog).toBeHidden()
  })
})

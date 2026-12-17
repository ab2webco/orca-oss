import { spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// The runner's daemon cannot be restarted here, so `sudo`, `systemctl` and `docker` are fakes on
// PATH: the fake docker reports the mirrors the daemon.json under test holds (ORCA-1784).

const SCRIPT = path.resolve(import.meta.dirname, 'use-docker-registry-mirror.sh')

async function fakeHost({ daemonJson, dockerInfo }) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'orca-docker-mirror-'))
  const config = path.join(dir, 'daemon.json')
  const callLog = path.join(dir, 'calls.log')
  if (daemonJson !== undefined) {
    await fs.writeFile(config, daemonJson, 'utf8')
  }
  const write = (name, body) =>
    fs.writeFile(path.join(dir, name), `#!/usr/bin/env bash\n${body}`, { mode: 0o755 })
  await write('sudo', `printf 'sudo %s\\n' "$*" >>${JSON.stringify(callLog)}\nexec "$@"\n`)
  await write('systemctl', `printf 'systemctl %s\\n' "$*" >>${JSON.stringify(callLog)}\n`)
  await write(
    'docker',
    dockerInfo ??
      `node -e 'const c = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); process.stdout.write(JSON.stringify((c["registry-mirrors"] ?? []).map((m) => m.replace(/\\/?$/, "/"))))' ${JSON.stringify(config)}\n`
  )
  return { dir, config, callLog }
}

async function run(host) {
  const result = spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${host.dir}:${process.env.PATH}`,
      DOCKER_DAEMON_JSON: host.config
    }
  })
  const calls = await fs.readFile(host.callLog, 'utf8').catch(() => '')
  return { ...result, calls }
}

describe('use-docker-registry-mirror.sh', () => {
  it('puts mirror.gcr.io first and keeps every other daemon setting', async () => {
    const host = await fakeHost({
      daemonJson:
        '{"exec-opts":["native.cgroupdriver=cgroupfs"],"registry-mirrors":["https://other.example"]}'
    })

    const result = await run(host)

    expect(result.status).toBe(0)
    expect(JSON.parse(await fs.readFile(host.config, 'utf8'))).toEqual({
      'exec-opts': ['native.cgroupdriver=cgroupfs'],
      'registry-mirrors': ['https://mirror.gcr.io', 'https://other.example']
    })
    expect(result.calls).toContain('systemctl restart docker')
    expect(result.stdout).toContain('https://mirror.gcr.io/')
  })

  it('writes a daemon.json when the runner has none', async () => {
    const host = await fakeHost({})

    const result = await run(host)

    expect(result.status).toBe(0)
    expect(JSON.parse(await fs.readFile(host.config, 'utf8'))).toEqual({
      'registry-mirrors': ['https://mirror.gcr.io']
    })
  })

  it('does not list the mirror twice on a second run', async () => {
    const host = await fakeHost({ daemonJson: '{"registry-mirrors":["https://mirror.gcr.io"]}' })

    expect((await run(host)).status).toBe(0)
    expect(JSON.parse(await fs.readFile(host.config, 'utf8'))['registry-mirrors']).toEqual([
      'https://mirror.gcr.io'
    ])
  })

  it('fails when the restarted daemon does not report the mirror', async () => {
    const host = await fakeHost({ daemonJson: '{}', dockerInfo: "echo '[]'\n" })

    const result = await run(host)

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Docker restarted without the mirror')
  })
})

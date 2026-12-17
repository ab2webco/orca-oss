import { spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// A Docker Hub refusal cannot be provoked on demand, so the script runs against a fake `docker`
// on PATH that refuses pulls from the registries named in FAKE_DOCKER_REFUSE (ORCA-1784).

const SCRIPT = path.resolve(import.meta.dirname, 'pull-git-compat-image.sh')
const DIGEST = 'sha256:c0280cf9572316299b08544065d3bf35db65043d5e3963982ec50647d2746e26'

async function fakeDocker() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'orca-git-compat-pull-'))
  const callLog = path.join(dir, 'calls.log')
  await fs.writeFile(
    path.join(dir, 'docker'),
    `#!/usr/bin/env bash
printf '%s\\n' "$*" >>${JSON.stringify(callLog)}
ref="\${@: -1}"
for registry in $FAKE_DOCKER_REFUSE; do
  case "$ref" in
    "$registry"/*)
      echo 'Error response from daemon: authentication required - incorrect username or password' >&2
      exit 1
      ;;
  esac
done
echo "$ref"
`,
    { mode: 0o755 }
  )
  return { dir, callLog }
}

async function pull({ refuse = '', registries, args = ['alpine/git', DIGEST] } = {}) {
  const { dir, callLog } = await fakeDocker()
  const result = spawnSync('bash', [SCRIPT, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      FAKE_DOCKER_REFUSE: refuse,
      ORCA_GIT_COMPAT_PULL_BACKOFF: '0',
      ...(registries === undefined ? {} : { ORCA_GIT_COMPAT_REGISTRIES: registries })
    }
  })
  const calls = await fs.readFile(callLog, 'utf8').then(
    (text) => text.trim().split('\n'),
    () => []
  )
  return { ...result, calls }
}

describe('pull-git-compat-image.sh', () => {
  it('pulls from mirror.gcr.io first, so a Docker Hub refusal never comes into play', async () => {
    const result = await pull({ refuse: 'docker.io' })

    expect(result.status).toBe(0)
    expect(result.stdout).toBe(`mirror.gcr.io/alpine/git@${DIGEST}\n`)
    expect(result.calls).toEqual([`pull --quiet mirror.gcr.io/alpine/git@${DIGEST}`])
  })

  it('falls back to another registry when Docker Hub refuses the pull', async () => {
    const result = await pull({ refuse: 'docker.io', registries: 'docker.io mirror.gcr.io' })

    expect(result.status).toBe(0)
    expect(result.stdout).toBe(`mirror.gcr.io/alpine/git@${DIGEST}\n`)
    expect(result.stderr).toContain('authentication required')
    expect(result.calls).toEqual([
      `pull --quiet docker.io/alpine/git@${DIGEST}`,
      `pull --quiet docker.io/alpine/git@${DIGEST}`,
      `pull --quiet mirror.gcr.io/alpine/git@${DIGEST}`
    ])
  })

  it('falls back to Docker Hub when the mirror fails', async () => {
    const result = await pull({ refuse: 'mirror.gcr.io' })

    expect(result.status).toBe(0)
    expect(result.stdout).toBe(`docker.io/alpine/git@${DIGEST}\n`)
    expect(result.calls).toHaveLength(3)
  })

  it('fails, printing no image, when every registry refuses', async () => {
    const result = await pull({ refuse: 'mirror.gcr.io docker.io' })

    expect(result.status).toBe(1)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain(
      `no registry in 'mirror.gcr.io docker.io' served alpine/git@${DIGEST}`
    )
    expect(result.calls).toHaveLength(4)
  })

  it('refuses a tag, because only a digest guarantees each registry serves the same image', async () => {
    const result = await pull({ args: ['alpine/git', 'v2.49.1'] })

    expect(result.status).toBe(2)
    expect(result.calls).toEqual([])
  })
})

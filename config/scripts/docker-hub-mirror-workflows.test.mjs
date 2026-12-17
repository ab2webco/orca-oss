import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'

// Steps that build or pull a Docker Hub image: each refusal by Docker Hub turned a merge-queue
// group red until the daemon used a registry mirror first (ORCA-1784).
const DOCKER_HUB_STEPS = [
  'run-headless-serve-shutdown-docker.mjs',
  'test:e2e:ssh-docker',
  'ORCA_E2E_SSH_DOCKER=1'
]
const MIRROR_STEP = 'bash config/scripts/use-docker-registry-mirror.sh'

function dockerHubJobs(file) {
  const workflow = parse(readFileSync(file, 'utf8'))
  return Object.entries(workflow.jobs).flatMap(([name, job]) => {
    const steps = job.steps ?? []
    const first = steps.findIndex((step) =>
      DOCKER_HUB_STEPS.some((marker) => step.run?.includes(marker))
    )
    return first === -1 ? [] : [{ name: `${file}#${name}`, steps, first }]
  })
}

describe('Docker Hub registry mirror in CI', () => {
  const jobs = ['.github/workflows/pr.yml', '.github/workflows/e2e.yml'].flatMap(dockerHubJobs)

  it('finds the jobs that build Docker Hub images', () => {
    expect(jobs.map((job) => job.name).sort()).toEqual([
      '.github/workflows/e2e.yml#changed-e2e',
      '.github/workflows/e2e.yml#ssh-docker-watcher-isolation',
      '.github/workflows/pr.yml#package'
    ])
  })

  it.each(jobs.map((job) => [job.name, job]))(
    '%s sets the registry mirror before its first Docker Hub step',
    (_name, job) => {
      const mirror = job.steps.findIndex((step) => step.run === MIRROR_STEP)
      expect(mirror).toBeGreaterThanOrEqual(0)
      expect(mirror).toBeLessThan(job.first)
    }
  )
})

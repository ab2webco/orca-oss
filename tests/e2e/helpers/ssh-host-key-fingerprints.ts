import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import path from 'node:path'

export { SSH_HOST_KEY_ACCEPT } from '../../../src/shared/ssh-types'

/** SHA256 fingerprints from `ssh-keygen -l -E sha256` lines, as Orca's first-contact prompt shows them. */
export function parseSshKeygenFingerprints(listing: string): string[] {
  return listing
    .split('\n')
    .map((line) => line.trim().split(/\s+/)[1] ?? '')
    .filter((fingerprint) => fingerprint.startsWith('SHA256:'))
}

/** Read from the server's own key files, the way a person checks a fingerprint out of band. */
export function readLocalSshHostKeyFingerprints(dir = '/etc/ssh'): string[] {
  let files: string[]
  try {
    files = readdirSync(dir).filter((name) => /^ssh_host_.*_key\.pub$/.test(name))
  } catch {
    return []
  }
  return files.flatMap((name) =>
    parseSshKeygenFingerprints(
      execFileSync('ssh-keygen', ['-l', '-E', 'sha256', '-f', path.join(dir, name)], {
        encoding: 'utf8'
      })
    )
  )
}

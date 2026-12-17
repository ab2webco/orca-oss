import { describe, expect, it } from 'vitest'
import type { IFilesystemProvider } from './providers/types'
import { remoteLinkedWorktreeMainCheckoutOf } from './remote-linked-worktree-main-checkout'

/** A remote host whose files are `files` and whose realpath maps through `links`. */
function hostOf(
  files: Record<string, string>,
  links: Record<string, string> = {}
): IFilesystemProvider {
  return {
    readFile: async (path: string) => {
      if (!(path in files)) {
        throw Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' })
      }
      return { content: files[path], isBinary: false }
    },
    realpath: async (path: string) => links[path] ?? path
  } as unknown as IFilesystemProvider
}

const HOME = '/home/fab'

describe('remoteLinkedWorktreeMainCheckoutOf (ORCA-1798)', () => {
  it('names the main checkout of a linked worktree', async () => {
    const host = hostOf({
      '/home/fab/wt/.git': 'gitdir: /home/fab/repo/.git/worktrees/wt\n',
      '/home/fab/repo/.git/worktrees/wt/commondir': '../..\n'
    })

    await expect(remoteLinkedWorktreeMainCheckoutOf(host, '/home/fab/wt', HOME)).resolves.toBe(
      '/home/fab/repo'
    )
  })

  it('names the checkout by its realpath, the key Claude reads', async () => {
    const host = hostOf(
      {
        '/home/fab/wt/.git': 'gitdir: /home/fab/link/.git/worktrees/wt\n',
        '/home/fab/link/.git/worktrees/wt/commondir': '../..\n'
      },
      { '/home/fab/link': '/srv/code/repo' }
    )

    await expect(remoteLinkedWorktreeMainCheckoutOf(host, '/home/fab/wt', HOME)).resolves.toBe(
      '/srv/code/repo'
    )
  })

  it('names nothing for a worktree of a bare repository', async () => {
    const host = hostOf({
      '/home/fab/wt/.git': 'gitdir: /srv/code/repo.git/worktrees/wt\n',
      '/srv/code/repo.git/worktrees/wt/commondir': '../..\n'
    })

    await expect(remoteLinkedWorktreeMainCheckoutOf(host, '/home/fab/wt', HOME)).resolves.toBe(null)
  })

  it.each([
    ['the filesystem root', '/.git/worktrees/wt', '../..'],
    ['the home folder', '/home/fab/.git/worktrees/wt', '../..'],
    ['a commondir that climbs to the root', '/home/fab/repo/.git/worktrees/wt', '/.git']
  ])('names nothing when the checkout would be %s', async (_label, gitDir, commonDir) => {
    const host = hostOf({
      '/home/fab/wt/.git': `gitdir: ${gitDir}\n`,
      [`${gitDir}/commondir`]: `${commonDir}\n`
    })

    await expect(remoteLinkedWorktreeMainCheckoutOf(host, '/home/fab/wt', HOME)).resolves.toBe(null)
  })

  it('names nothing when the realpath lands on the home folder', async () => {
    const host = hostOf(
      {
        '/home/fab/wt/.git': 'gitdir: /home/fab/link/.git/worktrees/wt\n',
        '/home/fab/link/.git/worktrees/wt/commondir': '../..\n'
      },
      { '/home/fab/link': '/home/fab' }
    )

    await expect(remoteLinkedWorktreeMainCheckoutOf(host, '/home/fab/wt', HOME)).resolves.toBe(null)
  })
})

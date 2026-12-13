// Real-binary coverage for which local branch a worktree removal deletes: squash and rebase merges
// rewrite commit ids, so only Git itself can prove the merge proof and the default-branch guard agree.
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeWorktree } from './worktree'
import { whenWorktreeTrashDeletionsSettled } from '../worktree-trash'
import { removeWorktreeOp } from '../../relay/git-handler-worktree-remove'
import { GitCapabilityCache } from '../../shared/git-capability-cache'
import type { RemoveWorktreeResult } from '../../shared/worktree/create-types'

let scratchDir = ''
let originPath = ''
let repoPath = ''
let workspaceRoot = ''

function git(
  args: string[],
  cwd: string,
  opts: { stdin?: string } = {}
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    // Why: Git exits before reading an unused stdin, and writing to it then raises EPIPE on Linux.
    const child = spawn('git', args, {
      cwd,
      stdio: [opts.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    child.stdout?.on('data', (chunk) => (stdout += chunk))
    child.stderr?.on('data', (chunk) => (stderr += chunk))
    child.on('error', reject)
    child.on('close', (code) =>
      code === 0
        ? resolve({ stdout, stderr })
        : reject(Object.assign(new Error(`git ${args[0]} exited ${code}: ${stderr}`), { stderr }))
    )
    if (opts.stdin !== undefined) {
      child.stdin?.on('error', () => {})
      child.stdin?.end(opts.stdin)
    }
  })
}

async function commitFile(cwd: string, file: string, content: string, message: string) {
  await writeFile(join(cwd, file), content)
  await git(['add', file], cwd)
  await git(['commit', '-qm', message], cwd)
}

async function localBranchExists(branch: string): Promise<boolean> {
  return (await git(['branch', '--list', branch], repoPath)).stdout.trim().length > 0
}

async function addWorktree(branch: string): Promise<string> {
  const path = join(workspaceRoot, branch)
  await git(['worktree', 'add', '-q', '-b', branch, path, 'main'], repoPath)
  await git(['config', `branch.${branch}.base`, 'refs/remotes/origin/main'], repoPath)
  return path
}

async function cloneOrigin(name: string): Promise<string> {
  const path = join(scratchDir, name)
  await git(['clone', '-q', originPath, path], scratchDir)
  await git(['config', 'user.email', 'host@example.invalid'], path)
  await git(['config', 'user.name', 'Hosted Merge'], path)
  return path
}

async function squashMergeOnOrigin(branch: string): Promise<void> {
  // A hosted "Squash and merge": one new commit on main whose diff is the branch's net change.
  const mergePath = await cloneOrigin(`squash-${branch}`)
  await git(['fetch', '-q', repoPath, `refs/heads/${branch}:refs/heads/${branch}`], mergePath)
  await git(['merge', '--squash', '-q', branch], mergePath)
  await git(['commit', '-qm', `${branch} (#1)`], mergePath)
  await git(['push', '-q', 'origin', 'main'], mergePath)
}

async function rebaseMergeOnOrigin(branch: string): Promise<void> {
  const mergePath = await cloneOrigin(`rebase-${branch}`)
  await git(['fetch', '-q', repoPath, `refs/heads/${branch}:refs/heads/${branch}`], mergePath)
  await git(['rebase', '-q', 'main', branch], mergePath)
  await git(['push', '-q', 'origin', `${branch}:main`], mergePath)
}

async function editOnOriginMain(file: string, content: string): Promise<void> {
  const editPath = await cloneOrigin(`edit-${file}-${content.length}`)
  await commitFile(editPath, file, content, `edit ${file}`)
  await git(['push', '-q', 'origin', 'main'], editPath)
}

async function addUnrelatedCommitsOnOriginMain(count: number): Promise<void> {
  const churnPath = await cloneOrigin('churn')
  let stream = ''
  for (let index = 1; index <= count; index += 1) {
    const message = `churn ${index}\n`
    const content = `churn ${index}\n`
    stream += `commit refs/heads/main\ncommitter Churn <churn@example.invalid> ${1_700_000_000 + index} +0000\n`
    stream += `data ${message.length}\n${message}`
    stream += index === 1 ? 'from refs/heads/main^0\n' : ''
    stream += `M 100644 inline churn.txt\ndata ${content.length}\n${content}\n`
  }
  await git(['fast-import', '--quiet'], churnPath, { stdin: stream })
  await git(['push', '-q', 'origin', 'main'], churnPath)
}

type RemoveWithBranchCleanup = (worktreePath: string) => Promise<RemoveWorktreeResult>

const removers: [string, RemoveWithBranchCleanup][] = [
  ['local removal', (worktreePath) => removeWorktree(repoPath, worktreePath)],
  [
    'SSH relay removal',
    (worktreePath) =>
      removeWorktreeOp(
        (args, cwd, opts) => git(args, cwd, opts),
        { worktreePath },
        new GitCapabilityCache()
      )
  ]
]

beforeEach(async () => {
  // realpath: macOS hands out /var/... temp paths while Git reports /private/var/...
  scratchDir = await realpath(await mkdtemp(join(tmpdir(), 'orca-merged-branch-removal-')))
  originPath = join(scratchDir, 'origin.git')
  repoPath = join(scratchDir, 'repo')
  workspaceRoot = join(scratchDir, 'workspaces')
  await mkdir(workspaceRoot, { recursive: true })
  await git(['init', '-q', '--bare', originPath], scratchDir)
  await git(['symbolic-ref', 'HEAD', 'refs/heads/main'], originPath)
  await git(['clone', '-q', originPath, repoPath], scratchDir)
  await git(['config', 'user.email', 'member@example.invalid'], repoPath)
  await git(['config', 'user.name', 'Member'], repoPath)
  await git(['checkout', '-q', '-b', 'main'], repoPath)
  await commitFile(repoPath, 'app.txt', 'line one\nline two\n', 'seed')
  await git(['push', '-q', '-u', 'origin', 'main'], repoPath)
  await git(['remote', 'set-head', 'origin', 'main'], repoPath)
  // The primary checkout sits on its own branch, as a lead's checkout often does.
  await git(['checkout', '-q', '-b', 'primary'], repoPath)
})

afterEach(async () => {
  await whenWorktreeTrashDeletionsSettled()
  await rm(scratchDir, { recursive: true, force: true })
})

describe.each(removers)('local branch after %s, against the real Git binary', (_, remove) => {
  async function featureWithTwoCommits(): Promise<string> {
    const path = await addWorktree('feature')
    await commitFile(path, 'app.txt', 'line one\nline two changed\n', 'first')
    await commitFile(path, 'app.txt', 'line one\nline two changed twice\n', 'second')
    return path
  }

  it('deletes a squash-merged branch after main later edits the same lines', async () => {
    const path = await featureWithTwoCommits()
    await squashMergeOnOrigin('feature')
    await editOnOriginMain('app.txt', 'line one\nline two rewritten on main\n')

    const result = await remove(path)

    expect(result.preservedBranch).toBeUndefined()
    expect(await localBranchExists('feature')).toBe(false)
  })

  it('deletes a squash-merged branch after main moves on by more than 200 commits', async () => {
    const path = await featureWithTwoCommits()
    await squashMergeOnOrigin('feature')
    await editOnOriginMain('app.txt', 'line one\nline two rewritten on main\n')
    await addUnrelatedCommitsOnOriginMain(210)

    const result = await remove(path)

    expect(result.preservedBranch).toBeUndefined()
    expect(await localBranchExists('feature')).toBe(false)
  })

  it('deletes a rebase-merged branch after main later edits the same lines', async () => {
    const path = await featureWithTwoCommits()
    await editOnOriginMain('other.txt', 'main moved before the merge\n')
    await rebaseMergeOnOrigin('feature')
    await editOnOriginMain('app.txt', 'line one\nline two rewritten on main\n')

    const result = await remove(path)

    expect(result.preservedBranch).toBeUndefined()
    expect(await localBranchExists('feature')).toBe(false)
  })

  it('keeps a squash-merged branch that gained a commit after the merge', async () => {
    const path = await featureWithTwoCommits()
    await squashMergeOnOrigin('feature')
    await editOnOriginMain('app.txt', 'line one\nline two rewritten on main\n')
    await commitFile(path, 'app.txt', 'line one\nunmerged follow-up\n', 'follow-up')

    const result = await remove(path)

    expect(result.preservedBranch?.branchName).toBe('feature')
    expect(await localBranchExists('feature')).toBe(true)
  })

  it('keeps an unmerged branch', async () => {
    const path = await addWorktree('feature')
    await commitFile(path, 'app.txt', 'line one\nwork in progress\n', 'wip')

    const result = await remove(path)

    expect(result.preservedBranch?.branchName).toBe('feature')
    expect(await localBranchExists('feature')).toBe(true)
  })

  it('keeps the default branch when its worktree is removed', async () => {
    const path = join(workspaceRoot, 'main')
    await git(['worktree', 'add', '-q', path, 'main'], repoPath)

    await remove(path)

    expect(await localBranchExists('main')).toBe(true)
  })

  it('keeps the branch origin/HEAD names even when it is not main or master', async () => {
    await git(['push', '-q', 'origin', 'main:trunk'], repoPath)
    await git(['fetch', '-q', 'origin'], repoPath)
    await git(['remote', 'set-head', 'origin', 'trunk'], repoPath)
    const path = join(workspaceRoot, 'trunk')
    await git(['worktree', 'add', '-q', '-b', 'trunk', path, 'origin/trunk'], repoPath)

    await remove(path)

    expect(await localBranchExists('trunk')).toBe(true)
  })

  it('keeps a branch that another branch records as its base', async () => {
    const path = join(workspaceRoot, 'develop')
    await git(['worktree', 'add', '-q', '-b', 'develop', path, 'main'], repoPath)
    await git(['branch', 'stacked', 'develop'], repoPath)
    await git(['config', 'branch.stacked.base', 'refs/heads/develop'], repoPath)

    await remove(path)

    expect(await localBranchExists('develop')).toBe(true)
  })

  it('still deletes a fully merged branch nothing protects', async () => {
    const path = await addWorktree('feature')

    const result = await remove(path)

    expect(result.preservedBranch).toBeUndefined()
    expect(await localBranchExists('feature')).toBe(false)
  })
})

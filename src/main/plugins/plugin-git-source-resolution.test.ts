import { describe, expect, it, vi } from 'vitest'
import { resolvePluginGitSource } from './plugin-git-source-resolution'

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const C = 'c'.repeat(40)
const D = 'd'.repeat(40)
const URL = 'https://github.com/example/plugin.git'

function fakeGit(refs: string, head = `${D}\tHEAD`) {
  return vi.fn(async (args: string[]) => (args.includes('HEAD') ? head : refs))
}

describe('resolvePluginGitSource', () => {
  const refs = [
    `${A}\trefs/tags/v1.0.0`,
    `${B}\trefs/tags/v1.2.0`,
    `${C}\trefs/tags/v1.2.0^{}`,
    `${D}\trefs/tags/v2.0.0-beta`,
    `${A}\trefs/heads/main`
  ].join('\n')

  it("pins an empty ref to the newest stable tag's peeled commit", async () => {
    await expect(resolvePluginGitSource({ url: URL, ref: '' }, fakeGit(refs))).resolves.toEqual({
      ok: true,
      url: URL,
      kind: 'latest-tag',
      ref: 'v1.2.0',
      commit: C
    })
  })

  it("keeps a tag's peeled commit even when its annotated object is listed after it", async () => {
    const reordered = [`${C}\trefs/tags/v3.0.0^{}`, `${B}\trefs/tags/v3.0.0`].join('\n')
    await expect(
      resolvePluginGitSource({ url: URL, ref: 'v3.0.0' }, fakeGit(reordered))
    ).resolves.toMatchObject({ kind: 'tag', commit: C })
  })

  it('resolves a named tag or branch, and says when the ref is not there', async () => {
    const git = fakeGit(refs)
    await expect(resolvePluginGitSource({ url: URL, ref: 'main' }, git)).resolves.toMatchObject({
      kind: 'branch',
      commit: A
    })
    await expect(resolvePluginGitSource({ url: URL, ref: 'v9' }, git)).resolves.toEqual({
      ok: false,
      reason: 'ref-not-found',
      ref: 'v9'
    })
  })

  it("falls back to the default branch's commit when the repository has no version tag", async () => {
    await expect(
      resolvePluginGitSource({ url: URL, ref: '' }, fakeGit(`${A}\trefs/heads/main`))
    ).resolves.toMatchObject({ kind: 'default-branch', commit: D })
  })

  it('takes a full commit as given and refuses a source it must not fetch', async () => {
    const git = fakeGit(refs)
    await expect(resolvePluginGitSource({ url: URL, ref: B }, git)).resolves.toMatchObject({
      kind: 'commit',
      commit: B
    })
    await expect(
      resolvePluginGitSource({ url: 'file:///tmp/plugin', ref: '' }, git)
    ).resolves.toMatchObject({ ok: false, reason: 'unreachable' })
    expect(git).not.toHaveBeenCalled()
  })

  it("reports an unreachable remote with Git's own words", async () => {
    const git = vi.fn(async () => {
      throw new Error('could not resolve host')
    })
    await expect(resolvePluginGitSource({ url: URL, ref: '' }, git)).resolves.toEqual({
      ok: false,
      reason: 'unreachable',
      error: 'could not resolve host'
    })
  })
})

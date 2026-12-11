import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { carryFirstRunAnswersIntoVault, withFirstRunAnswers } from './vault-first-run-answers'

// Why (ORCA-1687, S3a): a managed account launches on its own vault config, so the folder trust,
// .mcp.json server, external CLAUDE.md import and bypass warnings the user already answered in
// their own Claude came back as dialogs, and in the chat view the terminal that shows them is hidden.

const PROJECT = '/work/demo'

type ParsedConfig = Record<string, unknown> & {
  projects: Record<string, Record<string, unknown>>
}

function parse(content: string | null): ParsedConfig {
  return JSON.parse(content ?? 'null') as ParsedConfig
}

describe('withFirstRunAnswers', () => {
  it('carries trust, server approvals, external imports and the bypass warning into a fresh vault', () => {
    const user = {
      bypassPermissionsModeAccepted: true,
      theme: 'light',
      projects: {
        [PROJECT]: {
          hasTrustDialogAccepted: true,
          enabledMcpjsonServers: ['docs'],
          disabledMcpjsonServers: ['shell'],
          hasClaudeMdExternalIncludesApproved: true,
          enableAllProjectMcpServers: true,
          history: [{ display: 'private prompt' }]
        }
      }
    }
    const next = parse(withFirstRunAnswers('{"hasCompletedOnboarding":true}', user))
    expect(next.hasCompletedOnboarding).toBe(true)
    expect(next.bypassPermissionsModeAccepted).toBe(true)
    expect(next.projects[PROJECT]).toMatchObject({
      hasTrustDialogAccepted: true,
      enabledMcpjsonServers: ['docs'],
      disabledMcpjsonServers: ['shell'],
      hasClaudeMdExternalIncludesApproved: true,
      enableAllProjectMcpServers: true
    })
    // Only answers travel: not the user's prompts, not their display settings.
    expect(next.projects[PROJECT].history).toBeUndefined()
    expect(next.theme).toBeUndefined()
  })

  it("keeps the vault's own answers: a server it turned off stays off, and a refusal is never carried", () => {
    const vault = {
      projects: {
        [PROJECT]: {
          hasTrustDialogAccepted: true,
          enabledMcpjsonServers: ['shell'],
          disabledMcpjsonServers: ['docs'],
          allowedTools: ['Bash(ls)']
        }
      }
    }
    const user = {
      bypassPermissionsModeAccepted: false,
      projects: {
        [PROJECT]: {
          hasTrustDialogAccepted: false,
          enabledMcpjsonServers: ['docs', 'search'],
          disabledMcpjsonServers: ['shell', 'mail']
        }
      }
    }
    const next = parse(withFirstRunAnswers(JSON.stringify(vault), user))
    expect(next.bypassPermissionsModeAccepted).toBeUndefined()
    expect(next.projects[PROJECT]).toEqual({
      hasTrustDialogAccepted: true,
      enabledMcpjsonServers: ['shell', 'search'],
      disabledMcpjsonServers: ['docs', 'mail'],
      allowedTools: ['Bash(ls)']
    })
  })

  it('adds no entry for a folder the user never answered anything for', () => {
    const user = { projects: { '/work/other': { history: [], hasTrustDialogAccepted: false } } }
    expect(withFirstRunAnswers('{}', user)).toBe('{}')
  })

  it('returns the content unchanged when the vault already holds every answer', () => {
    const content = `${JSON.stringify(
      {
        bypassPermissionsModeAccepted: true,
        projects: { [PROJECT]: { hasTrustDialogAccepted: true } }
      },
      null,
      2
    )}\n`
    const user = {
      bypassPermissionsModeAccepted: true,
      projects: { [PROJECT]: { hasTrustDialogAccepted: true } }
    }
    expect(withFirstRunAnswers(content, user)).toBe(content)
  })

  it('refuses to rewrite a vault config that is not a JSON object', () => {
    expect(withFirstRunAnswers('[1]', { bypassPermissionsModeAccepted: true })).toBeNull()
    expect(withFirstRunAnswers('{oops', { bypassPermissionsModeAccepted: true })).toBeNull()
  })
})

describe('carryFirstRunAnswersIntoVault', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'orca-first-run-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it("writes the user's answers into the vault's config file", async () => {
    const userConfigFilePath = join(dir, 'user.json')
    const vaultConfigFilePath = join(dir, 'vault', '.claude.json')
    await writeFile(
      userConfigFilePath,
      JSON.stringify({ projects: { [PROJECT]: { hasTrustDialogAccepted: true } } })
    )
    await carryFirstRunAnswersIntoVault({ userConfigFilePath, vaultConfigFilePath })
    expect(
      parse(await readFile(vaultConfigFilePath, 'utf8')).projects[PROJECT].hasTrustDialogAccepted
    ).toBe(true)
  })

  it('leaves the vault alone when the user has no readable config', async () => {
    const vaultConfigFilePath = join(dir, '.claude.json')
    await writeFile(vaultConfigFilePath, '{"keep":1}')
    await carryFirstRunAnswersIntoVault({
      userConfigFilePath: join(dir, 'missing.json'),
      vaultConfigFilePath
    })
    await writeFile(join(dir, 'bad.json'), '{oops')
    await carryFirstRunAnswersIntoVault({
      userConfigFilePath: join(dir, 'bad.json'),
      vaultConfigFilePath
    })
    expect(await readFile(vaultConfigFilePath, 'utf8')).toBe('{"keep":1}')
  })
})

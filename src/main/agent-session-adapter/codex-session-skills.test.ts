import { describe, expect, it } from 'vitest'
import { CodexAppServerUnsupportedError } from '../codex/app-server/codex-app-server-request-error'
import { codexTurnInput } from './codex-server-requests'
import { CodexSessionCommands } from './codex-session-skills'

const REVIEW = { name: 'review', path: '/home/me/.codex/skills/review/SKILL.md' }

describe('Codex skills', () => {
  it('sends a picked skill the text names as a skill input, after the text', () => {
    expect(codexTurnInput([{ type: 'text', text: 'run $review on this' }], [REVIEW])).toEqual([
      { type: 'text', text: 'run $review on this' },
      { type: 'skill', name: 'review', path: REVIEW.path }
    ])
  })

  it('leaves out a picked skill the text no longer names', () => {
    expect(codexTurnInput([{ type: 'text', text: 'never mind' }], [REVIEW])).toEqual([
      { type: 'text', text: 'never mind' }
    ])
  })

  it("lists /compact and the folder's skills in the / menu, never /clear", async () => {
    const commands = new CodexSessionCommands()
    await commands.refresh(
      {
        request: async () => ({
          data: [
            {
              cwd: '/repo',
              skills: [
                { name: 'review', path: REVIEW.path, description: 'Review a diff' },
                { name: 'off', path: '/x/SKILL.md', enabled: false }
              ]
            }
          ]
        })
      },
      '/repo'
    )
    const rows = commands.catalog()
    expect(rows.map((row) => row.name)).toContain('compact')
    expect(rows.map((row) => row.name)).not.toContain('clear')
    expect(rows.find((row) => row.kind === 'skill')).toEqual({
      name: 'review',
      kind: 'skill',
      path: REVIEW.path,
      description: 'Review a diff'
    })
    expect(rows.some((row) => row.name === 'off')).toBe(false)
  })

  it('keeps the commands alone on a Codex without skills/list', async () => {
    const commands = new CodexSessionCommands()
    await commands.refresh(
      {
        request: async () => {
          throw new CodexAppServerUnsupportedError('codex app-server does not support skills/list')
        }
      },
      '/repo'
    )
    expect(commands.catalog().map((row) => row.name)).toContain('compact')
  })
})

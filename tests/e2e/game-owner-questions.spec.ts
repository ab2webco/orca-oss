import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { RuntimeClient, RuntimeClientError } from '../../src/cli/runtime-client'
import type { GameOwnerQuestion } from '../../src/shared/orchestrator-game-owner-questions'
import type { OrchestratorGameState } from '../../src/shared/orchestrator-game-state'

// The lead's questions to the person are records the host keeps, not chat text (ORCA-782).
test('a question asked of the person is kept, counted in game state and answered once', async ({
  electronApp,
  orcaPage
}) => {
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const client = new RuntimeClient(userDataDir, 30_000, null, null)

  const asked = await client.call<{ question: GameOwnerQuestion }>('game.ownerAsk', {
    worktreeId,
    ticket: 'orca-782',
    question: 'Ship the arcade in lab.111?',
    options: ['Yes', 'Wait for lab.112'],
    context: 'PR #41'
  })
  const { id } = asked.result.question
  expect(asked.result.question).toMatchObject({ ticket: 'ORCA-782', answer: null })

  const listed = await client.call<{ questions: GameOwnerQuestion[]; open: number }>(
    'game.ownerQuestions',
    { worktreeId }
  )
  expect(listed.result).toMatchObject({ open: 1, questions: [{ id }] })
  const state = await client.call<OrchestratorGameState>('game.state', { worktreeId })
  expect(state.result.openOwnerQuestions).toBe(1)

  const answered = await client.call<{ question: GameOwnerQuestion; repeated: boolean }>(
    'game.ownerAnswer',
    { worktreeId, id, option: 2 }
  )
  expect(answered.result).toMatchObject({
    question: { answer: { text: 'Wait for lab.112' } },
    repeated: false
  })
  const again = await client.call<{ repeated: boolean }>('game.ownerAnswer', {
    worktreeId,
    id,
    option: 2
  })
  expect(again.result.repeated).toBe(true)
  const refused = await client
    .call('game.ownerAnswer', { worktreeId, id, text: 'Yes' })
    .then(() => null)
    .catch((error: unknown) => error)
  expect(refused).toBeInstanceOf(RuntimeClientError)
  expect((refused as RuntimeClientError).message).toContain('already answered: Wait for lab.112')

  const after = await client.call<{ questions: GameOwnerQuestion[]; open: number }>(
    'game.ownerQuestions',
    { worktreeId, all: true }
  )
  expect(after.result).toMatchObject({ open: 0, questions: [{ id }] })
  expect(
    (await client.call<OrchestratorGameState>('game.state', { worktreeId })).result
      .openOwnerQuestions
  ).toBe(0)
})

// ORCA-1486: a question stops waiting when the lead withdraws it or its ticket's member is freed.
test('a question is withdrawn by the lead, and closed once its ticket member is freed', async ({
  electronApp,
  orcaPage
}) => {
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const client = new RuntimeClient(userDataDir, 30_000, null, null)
  const ask = async (ticket: string, question: string) =>
    (
      await client.call<{ question: GameOwnerQuestion }>('game.ownerAsk', {
        worktreeId,
        ticket,
        question
      })
    ).result.question.id
  const openIds = async () =>
    (
      await client.call<{ questions: GameOwnerQuestion[] }>('game.ownerQuestions', { worktreeId })
    ).result.questions.map((one) => one.id)

  const dropped = await ask('ORCA-1486', 'Ship it without the flag?')
  const freed = await ask('ORCA-1487', 'Merge #41 today?')
  const kept = await ask('ORCA-1488', 'Tag lab.124?')

  const withdrawn = await client.call<{ question: GameOwnerQuestion; repeated: boolean }>(
    'game.ownerWithdraw',
    { worktreeId, id: dropped, reason: 'Merged without it' }
  )
  expect(withdrawn.result).toMatchObject({
    question: { withdrawn: { by: 'lead', reason: 'Merged without it' } },
    repeated: false
  })
  await client.call('game.historyRecord', {
    worktreeId,
    record: {
      ticket: 'ORCA-1487',
      repo: null,
      branch: null,
      agent: 'claude',
      account: null,
      launchedAt: null,
      endedAt: new Date(Date.now() + 1000).toISOString(),
      outcome: 'merged',
      pr: '#41 merged',
      lastReport: null
    }
  })

  expect(await openIds()).toEqual([kept])
  expect(
    (await client.call<OrchestratorGameState>('game.state', { worktreeId })).result
      .openOwnerQuestions
  ).toBe(1)
  const refused = await client
    .call('game.ownerAnswer', { worktreeId, id: freed, text: 'Yes' })
    .then(() => null)
    .catch((error: unknown) => error)
  expect((refused as RuntimeClientError).message).toContain(
    'the member of each ticket it names was freed'
  )
  // Why both flags: an older Panel asks only for `all` and reads any unanswered question as open.
  const panel = await client.call<{ questions: GameOwnerQuestion[] }>('game.ownerQuestions', {
    worktreeId,
    all: true
  })
  expect(panel.result.questions.map((one) => one.id)).toEqual([kept])
  const audit = await client.call<{ questions: GameOwnerQuestion[] }>('game.ownerQuestions', {
    worktreeId,
    all: true,
    withdrawn: true
  })
  expect(audit.result.questions.map((one) => [one.id, one.withdrawn?.by ?? null])).toEqual([
    [dropped, 'lead'],
    [freed, 'freed'],
    [kept, null]
  ])
})

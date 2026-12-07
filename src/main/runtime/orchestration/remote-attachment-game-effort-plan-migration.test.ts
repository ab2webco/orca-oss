import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import Database from '../../sqlite/sync-database'
import { OrchestrationDb } from './db'
import { ORCHESTRATION_SCHEMA_VERSION } from './orchestration-schema-migration-ledger'
import { gameKindEffortPlanOf } from '../../../shared/orchestrator-game-effort-plan'

const receipt = (requestId: string) => ({
  callerFingerprint: 'peer',
  requestId,
  method: 'orchestration.federationAttachStart',
  payloadHash: requestId
})

describe('remote attachment effort plan migration (ORCA-1603)', () => {
  let db: OrchestrationDb | undefined
  let tempDir: string | undefined

  afterEach(() => {
    db?.close()
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('keeps a v40 remote member attached with no plan, then keeps the next one its lead sends', () => {
    tempDir = mkdtempSync(join(tmpdir(), 'orca-attachment-plan-migration-'))
    const dbPath = join(tempDir, 'orchestration.db')
    db = new OrchestrationDb(dbPath)
    db.close()
    db = undefined

    const oldDb = new Database(dbPath)
    oldDb.exec('ALTER TABLE remote_dispatch_attachments DROP COLUMN game_effort_plan')
    oldDb.pragma('user_version = 40')
    oldDb
      .prepare(
        `INSERT INTO remote_dispatch_attachments (
           dispatch_id, task_id, home_peer_fingerprint, protocol_version, runtime_epoch,
           state, worktree_id
         ) VALUES ('ctx_migrated', 'task', 'peer', 6, 'epoch', 'ready', 'wt-member')`
      )
      .run()
    oldDb.close()

    db = new OrchestrationDb(dbPath)
    const sqlite = (db as unknown as { db: Database.Database }).db
    expect(sqlite.pragma('user_version', { simple: true })).toBe(ORCHESTRATION_SCHEMA_VERSION)
    expect(db.getRemoteDispatchAttachment('ctx_migrated')).toMatchObject({
      state: 'ready',
      game_effort_plan: null
    })
    expect(db.getGameEffortPlanForWorktree('wt-member', 'ORCA-12')).toBeNull()

    const plan = gameKindEffortPlanOf('audit', 'claude-haiku-5-5')
    db.createRemoteDispatchAttachment({
      dispatchId: 'ctx_new',
      taskId: 'task_new',
      homePeerFingerprint: 'peer',
      protocolVersion: 6,
      runtimeEpoch: 'epoch',
      gameEffortPlan: { ticket: 'orca-12', plan },
      mutationReceipt: receipt('request_new')
    })
    db.recordRemoteAttachmentStage({
      dispatchId: 'ctx_new',
      stage: 'ready',
      worktreeId: 'wt-member'
    })
    expect(db.getGameEffortPlanForWorktree('wt-member', 'ORCA-12')).toEqual(plan)
  })
})

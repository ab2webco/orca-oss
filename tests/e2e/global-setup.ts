/**
 * Playwright globalSetup: builds the Electron app and creates a test git repo.
 *
 * Why: _electron.launch() needs the compiled output in out/main/index.js.
 * Running electron-vite build here ensures the tests are always against
 * the current source, without requiring the user to remember a manual step.
 *
 * Why: a dedicated test repo makes the suite idempotent — tests don't
 * depend on whatever the user has open. The repo path is written to a
 * temp file so the worker fixture can pick it up at runtime.
 */

import { execSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { prepareDockerSshRelayImage } from './helpers/docker-ssh-relay-image'
import {
  createSeededTestRepo,
  E2E_TEST_REPO_PATH_FILE_ENV,
  TEST_REPO_PATH_FILE
} from './helpers/seeded-test-repo'

export { E2E_TEST_REPO_PATH_FILE_ENV, TEST_REPO_PATH_FILE }
const ELECTRON_E2E_BUILD_TIMEOUT_MS = 300_000
const CLI_E2E_BUILD_TIMEOUT_MS = 120_000
const WEB_E2E_BUILD_TIMEOUT_MS = 300_000

export default function globalSetup(): void {
  // Why: workers and teardown need this run's path, never another concurrent run's.
  process.env[E2E_TEST_REPO_PATH_FILE_ENV] = TEST_REPO_PATH_FILE
  const root = process.cwd()
  const outMain = path.join(root, 'out', 'main', 'index.js')
  const outCli = path.join(root, 'out', 'cli', 'index.js')
  const outWeb = path.join(root, 'out', 'web', 'web-index.html')

  // ── 1. Build the bundled CLI ───────────────────────────────────────
  // Why the CLI first, and why it forces an Electron rebuild below:
  // tsconfig.cli.json emits with rootDir ../src and outDir ../out, so tsc writes
  // out/main/agent-hooks/managed-agent-hook-controls.js — the same path
  // electron.vite.config.ts declares as a plain-Node entry (deliberately, so it
  // survives electron-vite dev cleaning). tsc emits only that module's own
  // exports, while the bundled out/main/index.js imports symbols the vite chunk
  // re-exports through it, so tsc's copy shrinks that file from ~8700 lines to
  // ~120 and every one of those imports resolves to undefined. The app then
  // dies before its first window (getDefaultSettings: CLAUDE_STATUSLINE_ITEM_KEYS
  // is not iterable) and firstWindow times out. `build:desktop` runs build:cli
  // before build:electron-vite for exactly this reason.
  // The invariant this encodes: electron-vite must be the LAST writer of out/main.
  const cliBuildSkipped = Boolean(process.env.SKIP_BUILD) && existsSync(outCli)
  if (cliBuildSkipped) {
    console.error('[e2e] SKIP_BUILD set and out/cli/index.js exists — skipping CLI build')
  } else {
    console.error('[e2e] Building bundled CLI...')
    execSync('pnpm run build:cli', {
      cwd: root,
      stdio: 'inherit',
      timeout: CLI_E2E_BUILD_TIMEOUT_MS
    })
    console.error('[e2e] CLI build complete.')
  }

  // ── 2. Build the Electron app ──────────────────────────────────────
  // Why `cliBuildSkipped` gates the skip too: a workflow that pre-builds only
  // electron-vite and then runs with SKIP_BUILD=1 (golden-e2e-experiment.yml)
  // still has no out/cli, so the CLI build above runs and clobbers out/main.
  // Honouring SKIP_BUILD for the Electron build there would leave tsc as the
  // last writer, which is the failure this ordering exists to prevent.
  if (process.env.SKIP_BUILD && existsSync(outMain) && cliBuildSkipped) {
    console.error('[e2e] SKIP_BUILD set and out/main/index.js exists — skipping build')
  } else {
    // Why: --mode e2e is the build-time signal that exposes window.__store;
    // the explicit env var keeps older local overrides working too.
    console.error('[e2e] Building Electron app with electron-vite build --mode e2e...')
    execSync('npx electron-vite build --mode e2e', {
      env: { ...process.env, VITE_EXPOSE_STORE: 'true' },
      cwd: root,
      stdio: 'inherit',
      // Why: Windows renderer builds can exceed 120s on local/CI hosts even
      // when healthy; global setup should not fail before specs can run.
      timeout: ELECTRON_E2E_BUILD_TIMEOUT_MS
    })
    console.error('[e2e] Build complete.')
  }
  if (process.env.ORCA_E2E_WEB_CLIENT === '1') {
    if (process.env.SKIP_BUILD && existsSync(outWeb)) {
      console.error('[e2e] SKIP_BUILD set and web client exists — skipping web build')
    } else {
      // Why: paired-browser specs need the web bundle served by the runtime; ordinary Electron E2E does not.
      console.error('[e2e] Building paired runtime web client...')
      execSync('pnpm run build:web', {
        env: { ...process.env, VITE_EXPOSE_STORE: 'true' },
        cwd: root,
        stdio: 'inherit',
        timeout: WEB_E2E_BUILD_TIMEOUT_MS
      })
      console.error('[e2e] Web client build complete.')
    }
  }
  if (
    process.env.ORCA_E2E_SSH_LOCALHOST === '1' ||
    process.env.ORCA_E2E_SSH_DOCKER === '1' ||
    process.env.ORCA_E2E_NESTED_RUNTIME_SSH === '1'
  ) {
    // Why: the SSH specs deploy Orca's relay from out/relay. The
    // normal Electron E2E build does not produce that bundle, so build it only
    // for explicit SSH runs.
    console.error('[e2e] Building SSH relay bundle for SSH E2E...')
    execSync('pnpm run build:relay', {
      cwd: root,
      stdio: 'inherit',
      timeout: 120_000
    })
  }
  if (process.env.ORCA_E2E_SSH_DOCKER === '1' || process.env.ORCA_E2E_NESTED_RUNTIME_SSH === '1') {
    console.error('[e2e] Preparing Docker OpenSSH fixture image...')
    prepareDockerSshRelayImage(root)
  }

  // ── 3. Create a seeded test git repo ───────────────────────────────
  // Why: each test run gets its own git repo plus a secondary worktree, so the
  // suite is idempotent and worktree-switching tests run instead of skipping.
  const testRepoDir = createSeededTestRepo()
  console.error(`[e2e] Test repo created at ${testRepoDir}`)
}

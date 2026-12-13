import { resolve } from 'node:path'
import { configDefaults, defineConfig } from 'vitest/config'
import { readTestsAwaitingPort } from './scripts/upstream-port-tests-awaiting.mjs'

const windowsTestWorkerOptions = process.platform === 'win32' ? { maxWorkers: 4 } : {}

export default defineConfig({
  define: {
    ORCA_FEATURE_WALL_ENABLED: 'true'
  },
  resolve: {
    alias: {
      '@renderer': resolve('src/renderer/src'),
      '@': resolve('src/renderer/src')
    }
  },
  test: {
    environment: 'node',
    // Why: Node 26's undefined Web Storage globals prevent Vitest from installing happy-dom's.
    // Why --expose-gc: retention tests need a deterministic collection point to measure what a queue really holds.
    execArgv: ['--no-experimental-webstorage', '--expose-gc'],
    // Why: happy-dom drops MutationObserver callbacks on GC; keep them alive like a browser does.
    setupFiles: [
      resolve('config/scripts/happy-dom-mutation-observer-retention.ts'),
      // Why in setupFiles and not a separate script: a guard nobody remembers to
      // run is not a guard. This one runs in the same command as the tests.
      resolve('config/scripts/vitest-non-loopback-fetch-guard.ts'),
      resolve('config/scripts/vitest-pane-state-isolation.ts'),
      resolve('config/scripts/vitest-orca-cli-seal.ts'),
      // Only under the hang watchdog: it costs every worker a signal handler and
      // is read exactly once, when the run is already declared wedged.
      ...(process.env.ORCA_VITEST_HANG_JOURNAL
        ? [resolve('config/scripts/vitest-worker-active-resources-probe.ts')]
        : [])
    ],
    include: [
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'config/scripts/**/*.test.ts',
      'config/scripts/**/*.test.mjs',
      'tests/tools/**/*.test.mjs',
      'tests/e2e/**/*.unit.test.ts',
      // Why .spec: `claude plugin test` claims every *.test.ts in a mod folder for its own kit.
      'resources/claude-plugins/*/tests/**/*.spec.ts'
    ],
    // Why: copied upstream tests whose modules are not ported yet; the list names each and why.
    exclude: [...configDefaults.exclude, ...readTestsAwaitingPort().map(({ file }) => file)],
    // Why: the full suite runs heavy TS transforms plus real git/http fixtures;
    // the Vitest 5s defaults are too tight for the slowest integration cases.
    hookTimeout: 60_000,
    testTimeout: 30_000,
    // Why: Windows process and shell startup are slower under full-suite load;
    // macOS/Linux keep Vitest's default worker parallelism.
    ...windowsTestWorkerOptions
  }
})

# The main-process hang record

When Orca Lab's main process stops answering, Orca writes a record of what it was doing to
`<userData>/logs/main-hang-<pid>-<time>.txt`. Read this before you act on one, or change what it
records.

## Who writes it

| caller              | when                                                                              | file                                                                                           |
| ------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| in-process watchdog | the main thread misses its heartbeat (a worker thread in the same process)        | `src/main/hang-watchdog/main-thread-hang-watchdog-entry.ts`                                    |
| CLI                 | a CLI request to the runtime times out and a 3 s status check goes unanswered too | `src/cli/runtime/main-hang-record-hint.ts`, which starts `main-hang-capture-entry.ts` detached |

Both write the record with `writeMainThreadHangReport` in
`src/main/hang-watchdog/main-thread-hang-report.ts`. The CLI names the record in its timeout error,
and the watchdog appends `Main thread answered again after N ms.` when the stall clears.

## One capture at a time

Requests that time out together start one capture between them, even across separate CLI
processes, except in the rare case at the end of this section (ORCA-1820: three captures ran at
once at 16:22 on 2026-12-23, and five at 16:41). The claim is `logs/main-hang-<pid>-capture.lock`, created exclusively: it is written to a scratch file
and hard-linked into place, so nobody reads it half written. A second request names the running
capture's record instead of starting its own. A lock whose owner process has died, or that is older
than 90 s, no longer blocks anyone. To take one over, a claimant renames it aside, which only one
claimant can do, and checks that it still reads as the lock it judged left over; a lock that changed
is put back with the same exclusive create, which also works without hard links. A lock that cannot
be read counts as held for 5 s, then is taken over like a left-over one. The CLI hands its lock to
the detached capture process, so the lock does not look abandoned once the CLI exits. Each record
removes the locks a crashed capture left beside it.

Two captures of one stall are still possible in a rare case: while one claimant has a live lock set
aside to compare it, the path is empty for a moment, and a third request can create its own lock
there, or a prune can remove the set-aside file before it is put back. The lock only avoids
duplicate captures; a second one is harmless, while a lost record or a stuck lock would not be, so
the lock does not try to close this gap.

A capture that finds another one running writes a short record that says so and reads nothing. The
CLI never names that record; it names the one being written.

If the lock cannot be written (a denied or full disk), the CLI still returns its `runtime_timeout`
error with the same message and request id, and says it could not start recording.

## What it reads, in order

1. **Progress of the main process**: two readings of its CPU time and context switches, 2 s apart,
   with the machine's 1-minute load average and swap use. On macOS they come from
   `top -l 2 -s 2 -pid N -stats pid,time,csw`, and swap from `sysctl vm.swapusage`. On Linux they
   come from `/proc/N/stat` and every thread's `/proc/N/task/*/status`, and swap from
   `/proc/meminfo`. Windows has neither reading.
2. **Child processes** of the main process, from `ps` (PowerShell on Windows). A main thread parked
   in `spawnSync` shows the child it waits on here.
3. **Threads**: on macOS, a 3 s `sample` of every thread; on Linux, each thread's state, wait
   channel and syscall from `/proc`, read before `ps` runs (ORCA-1303).

The in-process watchdog skips step 1 except the load average: it cannot judge its own process, so
it goes straight to the child processes and `sample`.

One record has 60 s for all its commands, below the 90 s after which its lock reads as left over.
`top` gets at most 10 s, and `sysctl`, `ps -o stat=` and the `ps` listing 5 s each, so `sample`
keeps its full 30 s even when every earlier command hangs. PowerShell's listing on Windows gets up
to 30 s. A command that would start after the 60 s is skipped and the record says so.

The recorder only reads. It never signals the process it measures.

## The verdict

| verdict       | measured as                                                                | what helps                                                                                                                                 |
| ------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `no-progress` | CPU time and context switches did not move at all between the two readings | read the process state below it: `T` is a signal stop, and `kill -CONT <pid>` resumes it; `S` is what blocked threads show                 |
| `starved`     | they moved, and the load average was at least the CPU count                | if the machine was overloaded, freeing CPU and memory; on 2026-12-23 at 16:54 a web typecheck took load to 118 and swap to 17.6 of 18.4 GB |
| `running`     | they moved, and the load average was below the CPU count                   | read the child processes and threads                                                                                                       |
| `unknown`     | a reading failed, Windows, or the in-process watchdog wrote it             | a process cannot judge itself: its own recorder's work moves the counters, and a suspended process could not run it at all                 |

The verdict never goes past what was read. `unknown` is a valid answer. The counters cover every
thread, so `starved` and `running` cannot tell a busy main thread from one that waits; the record
says so. On macOS the gap between the readings is `top`'s 2 s interval; on Linux it is measured.

The process state line names `T` (signal stop; `kill -CONT` resumes it), `R` (runnable), `Z`
(exited, not reaped), on Linux `t` (stopped by a tracer), `D` (uninterruptible wait) and `S`
(interruptible wait), and on macOS `U` (uninterruptible wait) and `S` or `I` (sleeping).

`no-progress` is not called `suspended` because a process whose threads all block reads the same. On
macOS 27.2 on 2026-12-24, `sleep`, a `cat` waiting on a fifo, and a node process blocked in
`Atomics.wait` all moved 0 CPU time and 0 context switches in 2 s, exactly like a SIGSTOPped one. `ps`
showed `S` for the blocked ones and `T` for the stopped one. Whether a Mach task suspension shows `S` or
`T` is not measured. On 2026-12-23 at 16:22, `kill -CONT` revived the main process, which a blocked wait
would not explain. What stopped it is still open (ORCA-1820): killing `sample` mid-capture did not
leave a target suspended in 358 tries.

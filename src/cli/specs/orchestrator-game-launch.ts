import { GLOBAL_FLAGS, type CommandSpec } from '../args'
import {
  GAME_LAUNCH_OVERRIDE_FLAGS,
  GAME_LAUNCH_OVERRIDE_NOTES
} from './orchestrator-game-launch-flags'

export const GAME_LAUNCH_COMMAND_SPEC: CommandSpec = {
  path: ['game', 'launch'],
  summary: "Start one member for a ticket in its own worktree, as this project's lead",
  usage:
    'orca game launch <ticket> [--repo <selector>] [--on <host>] [--prompt <task>] [--agent <id>] [--account <email|id>] [--model <id>] [--effort <level>] [--kind <audit|implement|review|captures|bug-fix|feature|live-check>] [--phase <name:model:effort:why> ...] [--skip-mcp-check] [--mcp <names|none>] [--permission no-push|default] [--past-pr-cap <why>] [--past-busy <why>] [--past-start-block <why>] [--json]',
  allowedFlags: [
    ...GLOBAL_FLAGS,
    'ticket',
    'repo',
    'on',
    'prompt',
    'past-pr-cap',
    'past-busy',
    'past-start-block',
    'phase',
    ...GAME_LAUNCH_OVERRIDE_FLAGS
  ],
  positionalArgs: ['ticket'],
  notes: [
    'Run it from the lead terminal: the member reports to it through Orca orchestration.',
    "--phase name:model:effort:why (repeatable, as in `game plan`) gives a Claude member the lead's own effort plan at launch instead of its kind's default; on a paired host it travels with the start.",
    'The agent, model, cap and prompt come from orchestratorGame.orchestrator in orca.yaml or the project Settings.',
    'Refused when the project cap of running members is reached.',
    'Refused when the open PRs reach the cap, unless the ticket\'s own PR is one of them; --past-pr-cap "<why>" launches anyway and prints why.',
    'Refused when the target host is busy (load at its cores; on the lead\'s machine at three quarters, to keep room for its leads) or low on memory; --past-busy "<why>" launches anyway and prints why.',
    'Refused with --on when that host\'s last member start stopped at agent startup (a trust or first-run prompt), for 30 minutes or until a start there reaches ready; --past-start-block "<why>" launches there anyway once it is fixed.',
    "--repo starts the member in that repo's own new worktree instead of a child of the lead's.",
    "--on <host> starts the member on that paired host (a saved environment) in a new worktree of --repo, which is then the host's repo selector and required; it takes the same roster name and game as a local member. --account (or the project's accounts: auto) is resolved by the host against its own accounts and refused there when it has none usable; the result names the email it used.",
    "A relaunch reuses the ticket's idle worktree in that repo (its previous member's, else linked to the ticket, else named after it; an open PR breaks a tie); refused when an agent is live there or two still match.",
    '--prompt replaces the project launchPrompt for this member, for a task that is not implementing the ticket; {id}, {title}, {url} and {status} are filled.',
    ...GAME_LAUNCH_OVERRIDE_NOTES
  ],
  examples: [
    'orca game launch CIN-1232 --json',
    'orca game launch CIN-1232 --prompt "Run the Tambora test run of {id} and report pass/fail"',
    'orca game launch CIN-1232 --repo name:cineco-frontend --json',
    'orca game launch ORCA-831 --on imac --repo name:orca-oss',
    'orca game launch CIN-1631 --on imac --repo name:cineco-backend --account ana@example.com',
    'orca game launch CIN-1232 --agent codex --account ana@example.com'
  ]
}

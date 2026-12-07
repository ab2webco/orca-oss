---
name: setup
description: |
  Set up this project's Agent Teams game and lead in its orca.yaml by asking the person what they
  want to integrate (tracker To Do, buttons, MCP activity links, the lead and its rules, reviews,
  scene), reading the repo for what it already uses, and writing only what they confirm. Fire when the
  person runs /orca-game:setup, or says "configura el juego", "configura orca.yaml", "integra Jira
  / Tambora / Plane en el juego", "set up the game", "add a button to the game".
user_invocable: true
disable-model-invocation: false
allowed-tools: Bash, Read, Edit, Write, AskUserQuestion
---

# /setup — write this project's orca.yaml with the person

Talk in the person's language. Ask **one question at a time** (AskUserQuestion when available,
with the detected option first), and never write a value they did not confirm.
`CLI` below is `"$ORCA_GAME_CLI"`, the absolute path Orca sets in its game panes. If it is empty,
say this session was not started by Orca's game and stop; never run a bare `orca` (on Linux it is
usually the GNOME screen reader).

## 1. Read what is there

- `CLI game state --json`: the effective `config`, which layer set each key (`sources`), the
  `lead`, the `actions`, the `project` To Do and PRs, and `warnings`.
- The repo root's `orca.yaml`, if any. Keep every key and comment it already has.
- What the project already uses, so you can offer it instead of asking blind:
  - `CLAUDE.md` / `AGENTS.md`: flow rules (repo per ticket, review gates, no deploys, who merges).
  - Git remotes and sibling repos the work spans (a frontend and a backend, say).
  - Tracker: ticket keys in branches and commits (`CIN-123` Jira, `ORCA-12` Plane, `ENG-4` Linear),
    `jira` / `plane` / `linear` CLIs, their MCP servers.
  - MCP servers (`.mcp.json`, Claude settings) whose ids could become links (test runs, builds).
  - `bin/` and package scripts the person runs by hand (tests, cleanups, reports).

Say in three to six lines what you found, then ask.

## 2. Ask what to integrate

Offer only what applies, in this order, and skip what they decline:

1. **To Do** (`todo`): which tracker and project, and whether its link should run an action
   instead of opening the tracker's page (`todo.action`).
2. **Buttons** (`actions`, at most 6): what they repeat by hand. For each, a label, a slash
   command, and either a prompt for the lead or an MCP call. A prompt says what to run and what to
   report; work that is not the lead's goes to members (`game launch <id> --prompt "…"`). Offer an
   `icon` (ship flask tag review scan list pulse launch) and ask which go in the panel's row
   (`pin: true`, at most 3; the rest live in its ⋯ menu). A new button goes first.
3. **Orca's own** (`orcaActions`): wave, status, push, sweep and stop show in the panel on their
   own when they apply. Ask whether to turn one off (`wave: { enabled: false }`; stop never) or change
   its `label`, `icon` or `prompt` (no placeholders); the command stays.
4. **Activity links** (`activity`): an MCP tool whose ids should become chips (test runs, builds).
   Ask for one real id and its page URL, and derive `match` and `url` from them.
5. **Names** (`orchestrator.label`, `orchestrator.memberNames`): ask whenever `lead.label` is
   unset, even if the person came for something else; otherwise offer to change them.
   - The lead's name. With none given, write nothing: the lead is called Lead. Never offer or
     pick a name from the scene's roster for the lead.
   - Whether members keep the scene's names, which members take in order (list the active scene's
     roster from [reference.md](reference.md) or its scene file), or a list of their own
     (1 to 24, each up to 32 characters, none shaped like a ticket id such as `K-9`).
6. **The lead** (`orchestrator`): autostart, members at once (`cap`), agent and model, what a
   member is told (`launchPrompt`), and the project rules from step 1 the lead must follow
   (`rules`). The lead never does ticket work itself.
7. **Reviews** (`orchestrator.mergePolicy`): who approves a member's PR once an independent
   reviewer finds nothing open (`approver: lead` or `owner`), and whether Orca starts that reviewer
   itself on a green PR (`autoReview`). Then ask whether risky PRs (accounts and credentials,
   orchestration, SSH, the remote wire, release and CI) also get a second review: `secondReview`
   directly under `orchestratorGame:`, never inside `mergePolicy`, where an older Orca would drop the
   whole policy. It is opt-in: write it only on a yes, and leave the key out otherwise. Before asking, read which
   providers have managed accounts: `CLI account list --json` here, and the paired hosts in
   `CLI game fleet --json` (`hosts`); the Codex reviewer runs only on a paired host with a Codex
   account. With Codex there, say Codex reviews them. With only one provider (Claude accounts and
   no paired Codex), say the review will be an independent same-model judge that sees the diff and
   ticket but nothing the author or lead concluded. It acts only with `autoReview` on, so offer it
   only then.
8. **Look**: scene, HUD, rewards, `render` (`classic` 5-row pixel art, `hd` 9 to 14-row scene or `hd-compact` 7-row hd scene)
   and, for hd's day and night, `timezone` (`local` or the team's IANA zone, e.g. `America/Bogota`).

## 3. Write and check

- Show the YAML you will add or change, then write it after the person says yes. Edit in place;
  never drop their keys or comments.
- The exact keys and limits are in [reference.md](reference.md). Run `CLI game state --json` again
  (Orca re-reads orca.yaml on each refresh) and fix every `warnings` entry until there are none.
- Never put a token, password or private URL credential in orca.yaml: it is committed. A scene
  file the person marks as private stays out of git.
- Finish with what changed, the buttons and their slash commands, and that ↻ in the Panel shows it.

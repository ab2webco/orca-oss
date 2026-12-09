# orca-game

A game layer for Claude Code sessions that Orca runs as **Claude Agent Teams**. It is a Claude Code
mod (a hooks module drawn inside Claude Code's terminal UI), not an Orca panel plugin.

- **Quest mode.** Each reply opens with one plain heading row, the pane's character (a member's,
  or the lead's as its Team card names it) then its phase, a rule and the time into the turn
  (`Castillo · reviewing ——— 0:06`, or `asks you` in red for a question to you). The rule is struck spaces and nothing frames the reply,
  so a copied reply is plain text. Under the conversation a live line stands in for the spinner:
  glyph, name, phase, timer and current step (`✶ Castillo Reviewing 0:04 · gh pr view 923`), then
  `◆ … Waiting on you` with the question, or `✓ … Done` with the turn's length. The colours are
  prototype V30's in Orca's dark look and the panel's light tokens in its light look, which the game
  state reports; a narrow pane drops the rule, then the time, before a heading would wrap. Your
  own messages draw as Claude Code draws them, and tool steps fold to one muted `▸` line, errors left
  as they are. `on` (default), `zen` (also hides short working notes and tool lines) or `off`.
- **Flat mode.** Since the native Team panel (ORCA-1048) no mode draws a scene in the pane, so
  `flat` shows what `on` shows there. `/orca-game:mode flat` sets it for the session.
- **Above the prompt** only the live line and Jev's alert lines (a failed CI run, a stop, an
  escalation). The team, its scene, links and actions are in Orca's native Team panel since ORCA-1048;
  the band, the Fleet pane (Panel) and the allies strip that drew them in the pane are gone.
- **Rewards.** XP and level-ups, kept in the mod's `$.store` across sessions.
- **The cast.** A scene's `cast` adds a pet and the character that stands for Jev. The Team panel's
  Pixel scene draws them; the mod works out Jev's gestures in each pane and reports its latest
  decisions on its poll. See `docs/reference/orchestrator-game.md` (The cast).
- **No scene renderer.** The classic and hd scene renderers are gone (ORCA-1637): `render` is
  still read and reported but draws nothing, and ORCA-1638 decides whether it stays. The Team
  panel's Pixel style imports the parts it draws, the sky, land, daylight, outlined sprites and the
  lead's crown, from `hooks/scene-hd-*.ts` and `hooks/hd-*.ts`. See
  `docs/reference/orchestrator-game.md` (Render: classic, hd or hd-compact).

## Origin

Ported from the `o` plugin of `koombea/cineco-orchestrator` by **Jucer Orozco** (quest mode, the
pixel art, the band and the Fleet pane). Everything specific to that project (Jira, Tambora, cmux,
the coordination dir, wave/push/sweep actions, autostart) was removed; the fleet now comes only from
Orca's CLI.

The **Night Watch** (`vigilante`), **Crystal Saga** (`jrpg`) and **Beast Tamer** (`tamer`) scenes
are also his, from PR #32 of that repo: worlds, costumes, foes, cards and finales, with the
far layers (skyline, crystal spires, meadow, the signal) the Pixel scene draws through
`hooks/scene-hd-land.ts`.

## How Orca loads it

Orca ships this folder as `<resourcesPath>/claude-plugins/orca-game` and starts Claude Agent Teams
sessions with `claude --plugin-dir <that folder>`. It needs Claude Code 2.1.287 or later (function
hooks). Other agents never load it.

To try it by hand from a checkout:

```bash
claude --plugin-dir "$(pwd)/resources/claude-plugins/orca-game"
```

## Configuration

The env is the launch snapshot. Orca's live answer from `orca game state` (every 30 s and after
each turn) can change mode, scene, scene theme, HUD, rewards, render and timezone since, and
`/orca-game:mode` overrides the mode for the session:

| Variable                | Values                     | Default   | Effect                                                       |
| ----------------------- | -------------------------- | --------- | ------------------------------------------------------------ |
| `ORCA_GAME_MODE`        | `on`, `zen`, `flat`, `off` | `on`      | Quest mode                                                   |
| `ORCA_GAME_SCENE`       | a scene id                 | `quest`   | Art set; an unknown id falls back to `quest`                 |
| `ORCA_GAME_HUD`         | `1`/`0`, `true`/`false`    | `1`       | `0` keeps Claude Code's band and hides Jev's alerts          |
| `ORCA_GAME_REWARDS`     | `1`/`0`, `true`/`false`    | `1`       | `0` turns off XP and level-ups                               |
| `ORCA_GAME_RENDER`      | `classic`, `hd`            | `classic` | Reported only; draws nothing since ORCA-1637                 |
| `ORCA_GAME_TIMEZONE`    | `local` or an IANA zone    | `local`   | The clock hd's day and night follow                          |
| `ORCA_GAME_LOCALE`      | `en`, `es`                 | `en`      | Language of the game's words; anything else is English       |
| `ORCA_GAME_SCENE_THEME` | a theme name or `plain`    | unset     | The scene's theme every day; unset or unknown rotates by day |

A project's own scene file comes from `sceneFile` in its `orca.yaml`, which Orca reads and serves
through `orca game state`; the env never carries a path.

Other plugins can follow the game through its state `{ plugin: 'orca-game', key: 'absorbing' }`, a
`boolean` that is true exactly while the game draws other plugins' lines (mode not `off` and the HUD
on). It is written at load and on every change from the env, Orca's live config or
`/orca-game:mode`.

The words live in `hooks/game-strings.ts` (English) and `hooks/locales/`.

The `config` that `orca game state` reports overrides the variables while the session runs.

## Commands: `/orca-game:`

Typing `/orca-game:` lists every game command. Each is a plugin skill the mod answers itself
(`hooks/game-commands.ts`), so no model turn runs and no shell is involved; the engine refuses a
`:` in a name a mod registers, which is why they are skills.

| Command                               | What it does                                                                                                                                                                           |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/orca-game:state`                    | The game state from a fresh `orca game state`: each setting with its layer, this session's mode and render, the lead and its members with their slots, a held STOP, warnings and links |
| `/orca-game:mode on\|zen\|flat\|off`  | The mode for this session; alone, prints the mode and render                                                                                                                           |
| `/orca-game:render classic\|hd`       | The render for this session; alone, prints the mode and render                                                                                                                         |
| `/orca-game:demo`                     | Says the demo and the arcade are not in the pane any more; the arcade plays in the Team panel                                                                                          |
| `/orca-game:quest [args]`             | The long form taking all of the above (`render hd`, `zen`, `demo`)                                                                                                                     |
| `/orca-game:setup`, `/orca-game:lead` | Write the project's `orca.yaml` with you; make the session the project's lead                                                                                                          |

`/quest [args]` is the short form of `/orca-game:quest`, registered by the mod as `immediate` so
it runs at once even while a turn streams. A mode or render set this way is this
pane's alone: `orca game state` reports only Orca's layers, so `/orca-game:mode` and
`/orca-game:render` print the configured value and its layer beside an override, as in
`Render: hd (this session; the project's setting is classic, from default).` Project buttons
(`actions[].command` in `orca.yaml`) keep the names the project chose and are not under
`/orca-game:`.

## Fleet data: `orca game state --json`

Polled every 30 s and after each of the lead's turns. The answer is either the bare object or
`{ "result": { ... } }`. A missing or failing CLI means no fleet data: `/orca-game:state` says so,
the replies stay headed, and nothing throws. `hooks/game-state.ts` validates the shape and drops bad
entries.

```ts
{
  config: { mode, scene, hud, rewards, tracker },
  sources: { ... },
  warnings: string[],
  worktree: { id, path, branch, displayName },
  agents: [{ paneKey, displayName, agentType,
             state: 'working' | 'waiting' | 'idle' | 'done',
             toolName: string | null, isLeader: boolean,
             terminalHandle?: string /* term_…, kept only in that shape */,
             /* members only, as `game fleet` reads them: */
             ticket?, host /* paired host or 'local' */, accountEmail?, worktreeId?, branch?,
             pr?: number, ci? }],
  review: { provider: 'github' | 'gitlab' | 'bitbucket' | 'azure-devops' | 'gitea',
            number, title, url,
            state: 'open' | 'draft' | 'merged' | 'closed',
            ci: 'pending' | 'success' | 'failure' | 'neutral' | 'none' } | null,
  workItem: { provider: 'plane' | 'jira' | 'linear' | 'github' | 'gitlab',
              identifier, title, url, status,
              statusGroup: 'backlog' | 'todo' | 'in_progress' | 'review' | 'done' | 'cancelled' | 'unknown' } | null,
  extensions?: { scenes: [{ id: '<pluginKey>/<id>' | 'file:<path>', pluginId, definition: SceneDefinition }] }
}
```

## Phases and rewards

A session's own tool calls set its phase: an edit under `docs/` or to a Markdown file is the
**Sage**, any other edit the **Blacksmith**, tests and linters the **Knight**, `git push`,
`gh pr create` or `glab mr create` the **Herald**, and a merge (`gh pr merge`, `glab mr merge`) or a
tracker status change (`orca plane status set`, `orca linear status set`, a tracker MCP update) the
**Champion**. Teammates get theirs from their current tool, then from the worktree (an open review is
the Herald, a merged one or a work item in review or done is the Champion).

XP is earned only for a change seen between two polls of the same worktree, so a restart never
re-awards: review merged 100, CI turning green 20, work item to review 50, to done 70. A lead
(`role` not `member`) also earns the same for each member in its own worktree, plus 10 when a
member appears; those use the ids the member's pane would, so a shared store never counts one change
twice ([`hooks/fleet-rewards.ts`](hooks/fleet-rewards.ts)). Those are the defaults: `game state`
hands over the project's `rewardWeights` (0 turns a reward off and writes no row), and a host
older than that gets the defaults; the scoring table is in
`docs/reference/orchestrator-game.md`. A level needs 100 XP times the level, and a row that takes
XP away can lower the total but never the level below 1.

## Adding a scene

1. Add `hooks/scenes/<id>.ts` exporting a `SceneDefinition` (`hooks/scenes/scene-definition.ts`):
   a `Look` (sky, far layer, plants), a ten-column `Costume` and a message `Card` for each phase,
   the Storyteller card and the `band` palette (still required, though nothing draws it since
   ORCA-1048); optionally a `foe` for red CI (validated, drawn nowhere since ORCA-1635) and a
   merge `finale` (validated, drawn nowhere since ORCA-1637).
2. Add it to `SCENES` in `hooks/scenes/index.ts`, and its id to Orca's
   `ORCHESTRATOR_GAME_BUILT_IN_SCENES` (with a Settings label) so the picker offers it.
3. Select it with `ORCA_GAME_SCENE=<id>` or the `scene` setting.

The engine code reads only the definition, so nothing else changes.

An Orca plugin can also ship a scene as JSON (`contributes.gameScenes`, see
`docs/reference/plugin-development.md`). Orca serves it in `extensions.scenes` under the id
`<pluginKey>/<id>`; `hooks/scenes/scene-shape.ts` re-validates it, and `sceneOf` resolves it until
a poll stops serving it. Any id nothing serves draws `quest`.

A project's own scene file (`orchestratorGame.sceneFile`, see `docs/reference/orchestrator-game.md`)
arrives the same way under `file:<path in the worktree>` with `pluginId: 'file'`. Colors may be
integers or `#rrggbb` strings, as Orca's parser takes them.

## Development

- Pure logic tests (vitest, part of Orca's `npm test`):
  `npx vitest run --config config/vitest.config.ts resources/claude-plugins/orca-game`.
  They are `*.spec.ts` because `claude plugin test` claims every `*.test.ts` in a mod folder.
- Engine tests (`tests/engine.test.ts`, against Claude Code itself):
  `claude plugin test resources/claude-plugins/orca-game`.
- `claude plugin validate resources/claude-plugins/orca-game` checks the manifest and the module the
  way the engine loads it.
- Types: there is no command to generate them. Claude Code writes `.claude-plugin/types/` (the
  `claude-code` module, its built-in tools and connected MCP tools) every time it loads the mod from
  a `--plugin-dir` folder in an interactive session; the folder is gitignored and never packaged.
  After one such load, `npx tsc -p resources/claude-plugins/orca-game` type-checks the mod. Without
  it, point a `tsconfig.json` kept outside the folder at the declaration file the plugin-authoring
  skill writes and include `hooks`, `types` and `tests`.
- CI type-checks the mod in the `typecheck` job: `node config/scripts/write-claude-mod-types.mjs`
  writes the declarations with the pinned Claude Code (an unauthenticated interactive start, which
  lays them before its login screen), then `pnpm run check:orca-game-mod-typecheck-ratchet` holds
  the errors to `config/orca-game-mod-typecheck-baseline.txt`, which may only shrink. Specs that
  import `src/` or `node:` are excluded from the mod's `tsconfig.json` and checked by
  `config/tsconfig.orca-game-app-specs.json` with the app's settings; a new one goes in both lists.
  After bumping the Claude Code pin, run both commands locally with the new release on `PATH` and
  fix what the newer declarations report.

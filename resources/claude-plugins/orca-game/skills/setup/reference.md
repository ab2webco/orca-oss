# orca.yaml keys for the game

Everything sits under `orchestratorGame:`. Each key resolves on its own: global Settings, then
`orca.yaml`, then the project's Settings on this machine. `orca game state --json` reports every
invalid value in `warnings`, and that parser is the authority over this summary.

```yaml
orchestratorGame:
  mode: on # on | zen | off
  scene: quest # quest | vigilante | jrpg | tamer | <publisher>.<id>/<scene id>
  sceneFile: .orca/scenes/my-scene.json # optional: the project's own scene; wins over scene
  hud: true # teammate band above the prompt
  rewards: true # XP, level-ups, celebrations
  rewardWeights: # optional: XP per reward, 0 to 1000; 0 turns one off, an unset one keeps its default
    ci-green: 10 # review-merged 100, ci-green 20, work-item-review 50, work-item-done 70, member-claimed 10
    member-claimed: 0
  tracker: true # follow the worktree's linked work item
  render: hd # classic (5-row pixel art, the default) | hd (9 to 14-row 2D-HD scene) | hd-compact (the hd scene in 7 rows)
  timezone: America/Bogota # hd's day and night: local (the machine's clock, the default) | an IANA zone
  secondReview: true # optional, opt-in, needs mergePolicy.autoReview: a risky PR also gets Codex, or a blind same-model judge with one provider

  todo: # or: off
    provider: jira # plane | jira | linear | github | gitlab
    project: CIN # Plane project id, Jira project key, Linear team key
    workspace: my-site # optional: Plane workspace slug, Jira site id, Linear workspace id
    workPrompt: 'Work on {id}: {title} {url}' # optional: what "▶ work on" sends the lead
    action: todo # optional: the command of the action the To Do link runs instead of opening the tracker

  links: # at most 6, static
    - label: Test plan # at most 24 characters
      url: https://tests.example.com/projects/CIN # may use {workItem.identifier} {branch} {review.number}

  activity: # at most 8; an MCP call an agent makes becomes a chip
    - name: Test run # at most 24 characters
      tools: mcp__tests__* # tool name glob; every MCP tool when omitted
      match: 'TR-([A-Z]+)-\d+' # regex; {0} the match, {1}-{9} its groups
      url: https://tests.example.com/projects/{1}/runs/{0}

  actions: # at most 6; a later layer replaces the whole list
    - label: Test runs # at most 24 characters
      command: tests # optional slash command: lowercase, digits and -, up to 24
      prompt: | # sent to the lead as a turn; 1 to 2000 characters
        Launch one member per QA ticket to run its test run and report pass/fail.
    - label: To Do
      command: todo
      prompt: Read my open tickets with the jira CLI and show them by status. Do not launch anything.
    - label: Runs
      mcp: { server: tests, tool: list_test_runs, args: { project: CIN } } # runs from the Panel
    - label: Deploy
      command: deploy
      icon: ship # optional: ship flask tag review scan list pulse launch (play check stop are Orca's)
      pin: true # optional: in the panel's action row, at most 3; the rest live in its ⋯ menu
      prompt: Deploy to staging and tell me the result.

  orcaActions: # optional changes to Orca's lead actions: wave status push sweep stop
    wave: { enabled: false } # hides it; stop cannot be turned off
    sweep: { prompt: Close only with CI green. } # also label and icon; the command is fixed

  orchestrator: # the lead
    autostart: true # a plain session here starts as the lead
    label: Ada # the lead's name, at most 32 characters; unset, the lead is called Lead
    memberNames: [Ann, Bo, { en: Cid, es: Cide }] # 1 to 24, replaces the scene's roster; unset, the scene's
    cap: 4 # members running at once, 1 to 12; unset, Orca sizes it to the machine
    agent: claude
    model: claude-opus-5-5 # optional
    effort: medium # optional, only with model
    launchPrompt: | # optional: what a new member is told; {id} {title} {url} {status}
      /implement {id}
    pushPrompt: | # optional: what `game push` sends a stopped member
      Continue {id} from where you stopped.
    rules: | # optional, up to 4000 characters: appended to Orca's lead rules
      - [FE] tickets go to the frontend repo (--repo name:frontend).
    actions: true # false hides Orca's lead buttons (Wave, Status, Push, Sweep, Stop)
    accounts: auto # auto (also when unset): each member on its agent's freest managed account | default: Orca's own selection
    mergePolicy: # optional: who approves a member's PR after an independent review
      approver: lead # lead | owner (the person approves every PR)
      ownerWaits: none # with lead: none | user-visible | over-lines (then overLines: 400)
      autoReview: true # optional: Orca starts the reviewer on a green PR with no review
```

- The built-in scenes' rosters, which members take in order without `memberNames`:
  quest Arthur, Merlin, Lancelot, Guinevere, Gawain, Morgana, Percival, Tristan, Isolde, Galahad,
  Bedivere, Elaine; vigilante Nightjar, Raven, Lynx, Vesper, Specter, Onyx, Talon, Nova, Shade,
  Ember, Falcon, Cipher; jrpg Aerin, Kael, Lyra, Riven, Sora, Thane, Mira, Elara, Bryn, Corin,
  Faye, Zephyr; tamer Pip, Mochi, Bramble, Sprout, Pebble, Fern, Clover, Thistle, Puddle, Nibbles,
  Juniper, Biscuit. A scene file's roster is its `roster`.
- URLs must be `http(s)` with a literal host: no placeholder before the path.
- A placeholder in a prompt or link with no value in a worktree drops that link, or leaves the
  value empty in a prompt.
- Braces are placeholders everywhere: write `~/.local/state/x`, not `${XDG_STATE_HOME}/x`.
- A scene file's optional `cast` gives it a pet that `♥ Pet <name>` hearts (Clawd without one) and
  the character that acts out Jev's decisions (a referee without one); see "The cast" in
  `docs/reference/orchestrator-game.md`.

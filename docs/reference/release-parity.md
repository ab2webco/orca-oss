# Release parity

Some features exist in two forms: an original and a port of it. Before the owner tests a release,
`pnpm release:check` lists every behaviour a port does not fully have, from the tables below
([release-check.md](./release-check.md#parity)). A port that misses a behaviour of its original is
a defect the owner finds by hand unless it is written here (ORCA-1339).

Each table describes only what is built. A row is one behaviour a person sees in the original. The
`Port` cell starts with `yes`, `partial` or `no`, followed by what is missing. `Ticket` names the
ticket that built the port or tracks the gap, when there is one.

A PR that changes either form updates its row, or adds one, and names it on the PR template's
`Parity:` line. Keep the behaviour's words when only the port cell changes, since the check matches
rows by behaviour to list what changed in a release.

## 2D -> 3D team scene

The original is the 2D team scene (Pixel, Figures and Office). The ports are the Figures diorama
(Figures with the 3D option on) and the 3D Office (Office at Illustrated quality). Both fall back to
2D when WebGL is off.

| Behaviour                                | Original                                                                             | Port                                                                                                                                             | Ticket    |
| ---------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------- |
| One figure per member                    | A seat per member, and `+N` past the last seat                                       | partial: the Figures diorama draws no queued or starting member and no `+N`; the 3D Office has a figure per seat                                 | ORCA-1296 |
| Each member's state                      | Marks for needs you, blocked, prompt and done, with poses                            | partial: the 3D Office has the marks; the Figures diorama shows actions, with none for done and one sign for a pane prompt and an Inbox question | ORCA-1296 |
| Name tag over a member who needs you     | The asker's name over its figure                                                     | no: a sign only, in both                                                                                                                         |           |
| The lead's speech bubble                 | "Waiting for you" or the lead's step, in the card when no room                       | no: neither 3D scene gets the lead's line, and the card fallback never shows it                                                                  |           |
| The lead goes to a member who asks       | The lead walks to askers only                                                        | yes: by road, boat or mage in the diorama; the 3D Office brings the member to the lead's office                                                  | ORCA-1336 |
| A member hands in its report             | The member walks to the lead carrying it                                             | partial: a ring of light at the member in the diorama, no walk; nothing in the 3D Office                                                         |           |
| The advisor judges a pane                | Jev walks to the pane, gestures, throws the verdict and says its line                | partial: the diorama shows the line from a tower, without a walk; the 3D Office seats Jev with no line or verdict                                |           |
| A member arrives                         | It walks in with a welcome                                                           | yes: from the keep's gate in the diorama, the lobby door in the 3D Office                                                                        |           |
| A member leaves                          | It walks out with a goodbye                                                          | partial: the 3D Office walks it out; the diorama drops the figure                                                                                |           |
| A merge is celebrated                    | Everyone cheers, a burst, a trophy kept                                              | partial: confetti and a merged flag in the diorama; the 3D Office only sends the member to the games room                                        |           |
| A floor per machine                      | Office and Pixel draw a floor per machine with its name, an unreachable one darkened | yes: an island per machine with This machine and Offline chips; a floor per machine in the 3D Office, unreachable members faded                  | ORCA-1302 |
| Zoom to one machine                      | All and per-machine buttons, keys 1-9 and Esc                                        | partial: Follow the lead and Show all, drag, pinch and wheel; no per-machine zoom or keys                                                        |           |
| Hover a figure                           | An outline and a label with name, ticket, state and machine; long press on touch     | partial: a ring and the lit Team row, no label and no long press                                                                                 |           |
| A Team row lights its figure             | The hovered row's figure is outlined                                                 | yes                                                                                                                                              |           |
| Click a figure to open its pane          | Opens the member's pane                                                              | yes                                                                                                                                              |           |
| A figure looks like its Team list avatar | Same sheet as the Team list face                                                     | yes                                                                                                                                              | ORCA-1336 |
| Reduced motion                           | Walks settle in one frame; the advisor's line stays 6 s                              | partial: one still frame with no arrivals, flashes, advisor line or lead trip                                                                    |           |
| Launches stopped                         | The 2D Office draws a STOP sign                                                      | no                                                                                                                                               |           |
| The steward visits a member              | Its figure and line                                                                  | yes                                                                                                                                              | ORCA-1386 |

## Desktop -> phone

The original is the desktop Team panel. The port is the phone's Team sheet, which opens over a live
lead's terminal, the host screen's Team view (ORCA-1673) and the phone's Agent Teams settings.

| Behaviour                                     | Original                                                                                                           | Port                                                                                  | Ticket    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- | --------- |
| The member list                               | Each member with its avatar, status and line                                                                       | partial: name, ticket, machine, status dot and line, no avatar                        |           |
| A member's details                            | Branch, last tool, model choice, steward steps, usage with reset times                                             | partial: title, last mail and one usage line without reset times                      |           |
| An agent's subagents                          | A nested row under the lead's and each member's card: type, task, state and time                                   | no                                                                                    | ORCA-1012 |
| A member's PR, CI and review                  | PR, CI dot and review gate                                                                                         | yes                                                                                   |           |
| A member's model and effort                   | `model · effort`, and why the steward chose it                                                                     | partial: `model · effort` only                                                        |           |
| Answer a member that asks                     | Answer in Inbox or in its terminal                                                                                 | partial: both buttons, but the phone Inbox lists no question asked in a member's pane |           |
| Inbox, For you                                | Owner questions, questions in members' panes, undelivered questions                                                | partial: owner questions only, in the sheet and the host's Team view                  |           |
| Inbox, Waiting on lead, Threads and Answered  | Answer, override or dismiss a stuck item                                                                           | partial: read only                                                                    |           |
| A notification when someone asks              | A notification per question; a tap opens the Inbox                                                                 | yes                                                                                   |           |
| Go to the lead                                | Go to lead in the + menu, and the lead card's terminal button                                                      | yes                                                                                   |           |
| The lead card                                 | Expands to status, step, waits, question, machine, model and branch; Retire and Answer                             | partial: status, model, effort and member count, no expand, Retire or Answer          |           |
| Start a team                                  | Add member, Start fresh lead, Reopen team, Retire kept lead                                                        | partial: no Retire kept lead                                                          |           |
| Team actions                                  | Stop all, the action menu, New action and Edit                                                                     | partial: no New action or Edit                                                        |           |
| Resume after a stop                           | The stop banner's Resume                                                                                           | no: the banner shows the stop, with no Resume                                         |           |
| A member's own controls                       | Move to another account, Cancel launch, Remove                                                                     | no                                                                                    |           |
| The team scene                                | Every scene style, 2D and 3D                                                                                       | yes                                                                                   | ORCA-1302 |
| The advisor card                              | Jev's line in its card                                                                                             | yes                                                                                   |           |
| Level, arcade, dropped members, Display pages | Team level, the arcade, the dropped list and the Display carousel                                                  | partial: level and metrics only                                                       |           |
| PRs and the merge queue                       | The PRs tab                                                                                                        | yes                                                                                   |           |
| Machines                                      | The Machines tab, with Reconnect for an offline one                                                                | partial: no Reconnect                                                                 |           |
| Activity with no team                         | The Activity tab lists every running agent                                                                         | no                                                                                    |           |
| Agent Teams settings                          | Look, scene, quality, pace, scene file, scene theme, timezone, actions, names, lead model and cap, merge policy, status colours | partial: scene, scene style, names and status colours only                            |           |

## Local -> paired host

The original is a member the lead runs on its own machine. The port is a member it runs on a
paired host ([remote-host-placement.md](./remote-host-placement.md)).

| Behaviour                              | Original                                                                                   | Port                                                                                                            | Ticket    |
| -------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | --------- |
| Launch a member                        | `game launch` reuses the ticket's worktree or makes a child one; `game wave` launches many | partial: `game launch --on --repo` always makes a new top-level worktree, and `game wave` places none on a host |           |
| The member is a game member            | Name, band, character and the lead's scene                                                 | yes: on a host with the game-member capability                                                                  |           |
| The member in the fleet and Team panel | Its state from the local agent row                                                         | partial: state from the host, `unknown` when it does not answer in 3 s, no activity link                        |           |
| The member's subagents                 | Nested under its card, from its pane's hooks                                               | yes: relayed by its host; none from an older host                                                               | ORCA-1012 |
| The member's mail reaches the lead     | `worker_done`, heartbeat and `ask`                                                         | yes: through the relay                                                                                          |           |
| The lead's mail reaches the member     | Mail and answers to its questions                                                          | yes: addressed to `dispatch:<id>`; a terminal send from the lead's machine is refused                           |           |
| The member's PR, CI and review         | Read from the worktree's head, with the linked PR as fallback                              | partial: read by branch name only, and `game member` lists no commits                                           |           |
| Orca checks its report's artifacts     | PR at the branch head, commit on the branch, file in its worktree                          | yes: through the host's git and file reads, PR from the lead's repo; `unknown` if silent                        | ORCA-1601 |
| The lead's watch wakes                 | On any fleet change                                                                        | partial: on the member's mail only; state changes wait for the next poll                                        |           |
| Stop a member                          | Stops it and closes its terminal                                                           | yes: also releases its worktree on the host, keeping one with changes                                           |           |
| Open the member's pane                 | Focuses its pane                                                                           | partial: needs a window that has the host's worktree                                                            |           |
| The team scene shows it                | On the lead's floor                                                                        | yes: on its machine's floor or island                                                                           |           |
| Member cap                             | From this machine's memory and cores                                                       | yes: each host reports its own cap                                                                              |           |
| Resume after a restart                 | `game resume-members` from paused records                                                  | partial: only a member its host's restart put to sleep can be woken                                             |           |
| Move to another account                | `game move` from this machine's accounts                                                   | partial: the host picks from its own; a non-Claude member moves only with `--on`                                |           |
| Drop, adopt, remove and rebind         | Each on the local member                                                                   | yes: on a host that supports it                                                                                 |           |

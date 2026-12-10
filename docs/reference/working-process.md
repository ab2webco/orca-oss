# Proceso de trabajo

El board de Plane (proyecto **Orca Lab**) es la fuente de las tareas. No la conversación, no la
memoria de un agente, no un TODO en la cabeza de nadie. Si el trabajo no está en el board, todavía
no existe.

El harness de `.claude/` hace cumplir las partes que se olvidan solas. Lo que sigue explica el
porqué de cada guarda: todas nacieron de una falla real, no de una buena intención.

## El ciclo

1. **Arrancar por el board.** Al abrir sesión, el hook `SessionStart` inyecta lo que está en
   `In Progress` y `Todo`, ordenado por prioridad. No hace falta pedirlo.
2. **Leer el ticket completo antes de tocar código**: `orca plane issue <id> --comments`. Los
   comentarios suelen tener la corrección de alcance que el título no dice.
3. **Trabajo nuevo = ticket nuevo, primero.** `orca plane create --project <id> --title … --body-file …`.
   Un hallazgo que aparece a mitad de camino va a su propio ticket con la evidencia; no se cuela en
   el que estabas haciendo.
4. **Rama por unidad de trabajo**, nunca directo a `main`.
5. **Commits como unidades de trabajo**, cada uno con su porqué. Sin `Co-Authored-By` ni atribución
   de IA.
6. **PR contra `ab2webco/main`**, con qué entrega al usuario, qué NO cierra, y cómo se verificó.
7. **El merge a `main` lo hace GitHub, no el agente.** `main` exige el check `verify` de PR Checks
   (tests, y E2E cuando el PR lo dispara). El worker pushea, abre el PR y avisa con el número; el
   lead lo verifica y activa `gh pr merge <n> --auto --squash`, y GitHub lo integra sólo cuando
   `verify` está verde. Cada push corre sólo el set rápido; el resto corre una vez, en el merge
   queue ([ci-merge-queue.md](./ci-merge-queue.md)). No se le pide el merge al dueño. `main-merge-guard.py` rechaza cualquier
   otra forma (merge directo, `--admin`, push a `main`) y admite `--auto` sólo si la ruleset de
   `main` exige `verify`: lead y workers comparten la identidad de `gh`, así que la garantía está en
   el servidor, no en quién corre el comando. Si Claude Code deja de invocar `PreToolUse`, la guarda
   local falla abierta, pero los checks requeridos siguen en pie.
8. **Mover el estado en Plane** con `orca plane status set` en cada paso que no sea el merge: `In
Progress` al empezar y `Cancelled` lo que se abandona. El paso a `Done` lo da el barrido del lead
   cuando el PR mergea (ver [Ciclo de vida de un ticket](#ciclo-de-vida-de-un-ticket)). Un board que
   describe un estado viejo es peor que no tener board.
9. **Cerrar lo mergeado.** Tras el merge se cierran solas la worktree, la rama local y la remota
   (ver [Cierre de worktrees mergeadas](#cierre-de-worktrees-mergeadas)).
10. **Release** sólo con la página de [`release-check.md`](./release-check.md) publicada para el
    dueño, el checklist de `lab-release-smoke-check.md` pasado y sin worktrees mergeadas
    abiertas (ver [Release: desktop y mobile](#release-desktop-y-mobile)).

## Ciclo de vida de un ticket

Cada estado del proyecto **Orca Lab** en Plane, y quién lo mueve:

| Estado             | Qué significa                                                                     | Quién lo pone                                                                                                  |
| ------------------ | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `Backlog`          | Registrado, sin decidir cuándo                                                    | Quien crea el ticket                                                                                           |
| `Todo`             | Decidido, sin empezar; el `SessionStart` lo muestra por prioridad                 | El dueño o el lead al priorizar                                                                                |
| `In Progress`      | Alguien lo trabaja; `board-state-guard` lo exige para abrir el PR                 | El member o el lead al empezar, con `orca plane status set`                                                    |
| `Done`             | Su PR mergeó a `main`                                                             | El barrido del lead, solo; a mano sólo lo que se entregó sin PR o lo que el barrido retuvo y ya se resolvió    |
| `Cancelled`        | Abandonado, duplicado o cubierto por otro ticket, con un comentario que dice cuál | El lead o el dueño                                                                                             |
| `Awaiting Release` | Entregado fuera de un merge a orca-oss y esperando una publicación (tienda, APK)  | A mano, quien entrega ese trabajo; lo pasa a `Done` cuando la publicación sale. Un merge de orca-oss no lo usa |

Lo que espera una release de escritorio no se lleva en Plane: `release-check.mjs` lo saca del rango
de commits desde la última final ([`release-check.md`](./release-check.md)).

### El barrido mueve a `Done` lo que mergeó

`gh pr merge <n> --auto --squash` sólo encola el PR, así que ningún hook ve el merge aterrizar. Por
eso el paso a `Done` vive en `coordinator-sweep.sh`, que corre en la sesión del lead al abrirla y
cada 30 minutos: lee los últimos 60 PRs mergeados y los tickets `In Progress`, y
`config/scripts/merged-ticket-close.mjs` mueve a `Done` cada ticket que el cuerpo de un PR mergeado
nombra en una línea que empieza con `Fixes ORCA-<n>`. Después comenta el PR, el sha del merge y la
línea `Fixes` que leyó, para que un cierre equivocado se rastree y se revierta. Un ticket que el
barrido no cierra queda en `board-drift:` con el motivo:

| Motivo                | Cuándo                                                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `no-fixes-line`       | El PR mergeado lo nombra, pero no con `Fixes`: `Part of` y `Refs` nunca cierran                                                                  |
| `partial-fixes`       | Su línea `Fixes` dice `(part N of M)` o `do not close`: es una parte, no el cierre                                                               |
| `merged-before-sweep` | El PR mergeó antes del 2026-12-06, cuando el barrido empezó a cerrar: esos tickets se retuvieron en prosa y quedan para una persona              |
| `open-pr#<n>`         | Otro PR abierto lo nombra en el título o en su `Fixes`                                                                                           |
| `live-member`         | Una terminal en una worktree o rama con su id imprimió en los últimos 10 minutos                                                                 |
| `keep-open`           | Su comentario más nuevo que empieza con `Keep open:` o `Close:` es un `Keep open:`                                                               |
| `plan-<partes>-left`  | Su plan de división tiene partes sin mergear ni pasadas a otro ticket, leído como en `release-check.md`                                          |
| `changed-after-merge` | El ticket cambió después del merge (un comentario, una reapertura, un movimiento): un `Fixes` prueba que estaba hecho al mergear, no que lo siga |
| `state-time-unread`   | Plane no dio la hora del último cambio del ticket, así que no se puede descartar que se reabriera                                                |
| `plane-unread`        | Plane no respondió; el siguiente barrido lo reintenta                                                                                            |
| `move-failed`         | `orca plane status set` falló; no se comenta nada                                                                                                |

Por qué sólo `Fixes`: PRs parciales cerraron antes de tiempo ORCA-792, ORCA-686 y ORCA-775. Un PR que
entrega una parte dice `Part of ORCA-<n>`; el último dice `Fixes ORCA-<n>`.

La CLI de Plane no da el historial de estados, así que el barrido compara el `updatedAt` del ticket
con la hora del merge: cualquier cambio posterior (un comentario, volverlo a `In Progress`, moverlo)
lo deja para una persona. Por eso un ticket que el barrido cerró y alguien reabrió no se vuelve a
cerrar con el mismo PR.

Para retener un ticket desde antes del merge (capturas, una verificación en vivo, un seguimiento),
el lead comenta con una primera línea `Keep open: <por qué>`; un comentario posterior que empieza con
`Close: <por qué>` la suelta. Después del merge basta cualquier comentario, porque el ticket ya
cambió, y lo cierra a mano quien lo retuvo. Un cierre equivocado se revierte devolviendo el ticket a
`In Progress`.

El barrido sólo ve las terminales de la máquina del lead, así que un member en otro host cuenta
como vivo sólo si tiene un PR abierto o un plan con partes pendientes.

## Las guardas, y la falla que las originó

| Guarda                           | Qué hace                                                                                                                                                                                                                                                                                                                                               | Por qué existe                                                                                                                                                                                                                                                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session-start-plane-board.py`   | Inyecta el board al abrir sesión: todo `In Progress` y hasta 30 de `Todo` con el total, y dice si no pudo leerlo                                                                                                                                                                                                                                       | El board quedó describiendo un estado de hace horas mientras el trabajo real iba por otro lado                                                                                                                                                                                                                                         |
| `session-start-lead-recovery.sh` | En la sesión del lead, al abrirla o reabrirla (`startup\|resume`) reanuda los members pausados y lista PRs abiertos y worktrees con trabajo sin integrar. Sólo corre si `lead-session.sh` lo admite                                                                                                                                                    | Un lead reiniciado encontró a sus members pausados y tuvo que reanudarlos a mano; el hook vivía sin commitear en el checkout del dueño y se perdió al avanzar `main` (ORCA-987)                                                                                                                                                        |
| `lead-session.sh`                | Dice si esta sesión es la del lead: ni `ORCA_GAME_ROLE=member`, ni sin `ORCA_GAME_CLI`, ni en una worktree enlazada, y `game state` dice `lead`. Lo consultan el barrido, la recuperación y el cierre. El rol de member va antes porque `game state` puede decir `lead` en un member (ORCA-991)                                                        | Una sesión cualquiera recibía la orden de armar un Monitor, mergear PRs y borrar worktrees, y cada compactación corría un barrido de hasta 79 s (ORCA-1021)                                                                                                                                                                            |
| `orca_cli.py`, `orca-cli.sh`     | Resuelven la CLI de Orca para todos los hooks, por nombre y sin ejecutar ningún candidato: `ORCA_CLI_COMMAND`, `ORCA_GAME_CLI`, `orca-ide`, el shim de Orca; un `orca` suelto sólo en macOS y Windows. Un test que stubee `orca` debe fijar `ORCA_CLI_COMMAND`; si no, `vitest-orca-cli-seal.ts` falla su archivo (ORCA-1029)                          | En Linux un `orca` suelto puede ser el lector de pantalla de GNOME, que ignora argumentos inválidos y se queda corriendo (ORCA-1018)                                                                                                                                                                                                   |
| `status-line.py`                 | Muestra proyecto · rama · sin-commitear                                                                                                                                                                                                                                                                                                                | La status line por defecto no dice ni el directorio ni la rama, así que no había forma de saber dónde se estaba trabajando                                                                                                                                                                                                             |
| `pre-commit-branch-guard.py`     | Antes de commit/push dice rama, upstream y cuánto falta subir                                                                                                                                                                                                                                                                                          | Se hicieron 5 commits creyendo que iban a `main` cuando iban a una rama de feature, y se reportó "mergeado a main" siendo falso                                                                                                                                                                                                        |
| `main-merge-guard.py`            | Rechaza desde la Bash tool, en cualquier sesión (también la del lead en el worktree primario), cualquier push o merge que aterrice en `main`, salvo el auto-merge que espera al check requerido                                                                                                                                                        | Un worker mergeó el PR #73 a `main` por su cuenta, minutos después de que el mensaje que lo dirigía dijera que el merge lo hacía el coordinador. La única barrera era prosa en un brief                                                                                                                                                |
| `no-verify-guard.py`             | Niega un `git commit` con `--no-verify` o `-n`, un `git push --no-verify` y un `HUSKY=0` o `core.hooksPath` cambiado en el mismo comando, también dentro de `&&`, `bash -c`, `cmd /c` o `pwsh -Command`. Nombra el hook que se saltaría y pide arreglar lo que reporta; `git push -n` es un dry run y pasa                                             | Nada impedía saltarse `.husky/pre-commit` (lint-staged): ni una guarda ni una regla de settings miraba `--no-verify`, y la única mención era un test que pedía que otra guarda no lo sugiriera (ORCA-1512)                                                                                                                             |
| `oversized-pr-review-guard.py`   | Antes de un `gh pr merge` cuenta las líneas propias del PR (sin tests, datos ni lockfiles) y, si pasan de 400, lo dice en una nota. Nunca niega; si no puede medir, calla                                                                                                                                                                              | En ORCA-340 un PR de 1663 líneas pasó por cuatro rondas de review sin converger. Desde el 2026-11-03 (ORCA-981) el dueño quiere que se mergee lo que está en verde y el merge queue exige `verify`; la negación que quedaba sólo frenaba la cola del lead cuando no podía medir (ORCA-1023)                                            |
| `board-state-guard.py`           | Rechaza `gh pr create` si el ticket del PR no está en `In Progress`, y al mergear recuerda que el barrido lo moverá a `Done` si el cuerpo dice `Fixes`                                                                                                                                                                                                 | El board se quedó atrás mientras se trabajaba: PRs abiertos y mergeados con su ticket en `Backlog`, seis tickets creados que nadie movió, y uno cerrado por un merge que siguió abierto. Nada de eso se ve desde la terminal, así que recordarlo no alcanzó — `orca plane` no falla cuando el estado está mal, simplemente no se llama |
| `pr-attribution-guard.mjs`       | Niega `gh pr create\|edit` si el título, el `--body` o el archivo de `--body-file` acredita a una IA, con las reglas de `check-ai-attribution.mjs`                                                                                                                                                                                                     | El #912 llevó la firma de Claude Code: el member la escribió con la tool Write en un archivo y lo pasó con `--body-file`, y la guarda global del host miraba el texto del comando y ni existía en m1. El lead limpió a mano 11 cuerpos de PR (ORCA-1032)                                                                               |
| `test-result-guard.py`           | Lee el resumen de vitest y bloquea si hay rojos, ignorando el exit code                                                                                                                                                                                                                                                                                | **Medido**: `npm test` salió con exit code 0 reportando `Tests 6 failed \| 40082 passed`. Un gate que mire `$?` deja pasar un build roto                                                                                                                                                                                               |
| `merged-worktree-close-hook.mjs` | En la sesión del lead, al abrirla (`startup`) y tras un `gh pr merge` en posición de comando cierra worktree y ramas de PRs mergeados; antes de un comando cuyo texto parece un release (ver [Release: desktop y mobile](#release-desktop-y-mobile)) sólo lee, y lo rechaza si queda una worktree mergeada que no se cerraría o si no pudo verificarlo | El 2026-10-04 había 4 worktrees fuera de `main` y una (#432, ORCA-554) seguía abierta aunque se mergeó antes de `lab.91.rc`. Nada del harness borraba worktrees ni ramas, y el repo tiene `delete_branch_on_merge` en `false`                                                                                                          |
| `coordinator-sweep.sh`           | En la sesión del lead, al abrirla y cada 30 minutos con el Monitor (que sólo imprime la línea cuando cambia, y cada 6 h), lista PRs listos, rojos y retenidos y worktrees sobrantes, y mueve a `Done` cada ticket `In Progress` que un PR mergeado arregla (ver [Ciclo de vida de un ticket](#ciclo-de-vida-de-un-ticket))                             | `gh pr merge --auto` sólo encola, así que el hook que cerraba el ticket tras el merge nunca vio uno: los tickets mergeados quedaban `In Progress` hasta que el lead los movía a mano (ORCA-1020)                                                                                                                                       |

### Por qué el guard del board rechaza cuando no puede leer el board

Un board inaccesible y un board desalineado producen el mismo silencio, y tratar ese
silencio como consentimiento es exactamente cómo el board se quedó atrás. Por eso falla
cerrado. La salida existe y es explícita: `# no-ticket: <razón>` en el comando permite
seguir, pero deja escrito por qué se saltó la regla.

Al mergear, el ticket sale del **título del PR**: el coordinador mergea parado en `main`, así
que ninguna rama lo nombra y el comando lleva solo un número. La primera versión no leía el
título y rechazó tres merges verificados seguidos; sus once tests no lo cazaron porque todos
corrían desde una rama con nombre de ticket — el fixture se parecía al caller que sí permite
(ORCA-354).

### Un solo lector de comandos para todas las guardas

Las guardas de Bash en Python leen el comando con `simple_commands`
(`.claude/hooks/command_text.py`), que lo parte en los comandos que el shell correría de verdad:
saca los cuerpos de heredoc, las redirecciones y los comentarios, corta en `;`, `&`, `|`, `(`,
`)`, `` ` `` y saltos de línea sólo fuera de comillas, salta `then`, `do`, `!`, las asignaciones
y los envoltorios (`env`, `sudo`, `timeout`…) y abre los scripts de `bash -c`, `cmd /c`,
`pwsh -Command` y `wsl`. `gh_subcommand` lee `gh pr merge` aunque `-R o/r` vaya antes del
subcomando.

Cada guarda tenía su propio lector y cada uno fallaba en otra forma (ORCA-1023):
`main-merge-guard` partía sólo en espacios, así que un salto de línea, `true&&`, `then`,
`bash -c` o `gh pr -R o/r merge` le escondían el merge; el lexer de
`oversized-pr-review-guard` leía un `#` como comentario hasta el final de todo el comando; y
`board-state-guard`, con una regex, tomó dos veces en vivo un `|` entre comillas por un comando y
negó un `gh pr create` que no existía. Antes, el cuerpo de un heredoc leído como comando ya había
causado cuatro bloqueos falsos en una sesión (ORCA-362).

Lo que no cambió es la severidad: un comando ilegible que sí nombra un merge sigue rechazado,
y `gh pr create` sin ticket sigue rechazado. Se corrigió el alcance del análisis. Un `$(…)` dentro
de comillas dobles sigue sin leerse como comando.

### Las guardas corren en Python 3.9

El `python3` de macOS (`/usr/bin/python3`) es 3.9, y una sesión cuyo PATH lo encuentra primero
corre las guardas con él. Una guarda que revienta sale con 1, y Claude Code trata ese exit como
un error no bloqueante: el comando pasa sin revisar. Así estuvieron apagadas
`board-state-guard`, `main-merge-guard`, el hook que cerraba el ticket tras el merge (ya
retirado, ver [Ciclo de vida de un ticket](#ciclo-de-vida-de-un-ticket)) y
`oversized-pr-review-guard` en esas sesiones, por un `str | None` en una firma (ORCA-884,
ORCA-803). Las que anotan `X | Y` abren con `from __future__ import annotations`, y el job
`Claude hooks on Python 3.9` de la merge queue corre sobre 3.9 cada hook registrado en
`.claude/settings.json`, importa sin ejecutar los demás `.py` de la carpeta, nombra cada archivo que
falla y corre las suites de las guardas (ORCA-1038).

### Ciclo de vida del guard de merge

`minimumVersion` fija Claude Code 2.1.229 como piso de actualizaciones, no un requisito de arranque:
una instalación anterior todavía puede iniciar. La versión cubre el principal sospechoso upstream,
una fuga de handles del file watcher, pero no hay logs que prueben causalidad. Evita downgrades
futuros, pero no actualiza un proceso que ya está corriendo. Después de actualizar Claude Code o de cambiar
`.claude/settings.json` o `.claude/hooks/`, cerrá la sesión y arrancá una sesión nueva; no confíes en
que el hot reload haya incorporado una guarda nueva a una sesión larga.

Esto reduce la exposición al fallo observado en ORCA-206, pero no convierte al hook en una frontera
de seguridad. Si el host no lo invoca, el comando sigue su curso y no hay señal local confiable de
la ausencia. La protección obligatoria contra merges directos a `main` debe vivir en una ruleset de
la organización; el hook conserva valor como rechazo temprano y explicación dentro del agente.

### Cierre de worktrees mergeadas

Los PRs se mergean con squash, así que una rama mergeada nunca es ancestro de `main` y
`git branch --merged` las da a todas por abiertas. La prueba fiable es el `headRefOid` de un PR en
estado `MERGED`: la worktree está entregada si su head es ese commit o un ancestro suyo (quedó
detrás, por ejemplo tras un commit de review empujado desde otro clon; todo lo que tiene ya se
mergeó). Si ese commit no está en el repo local, se trae con
`git fetch --quiet <remoto> refs/pull/<N>/head` (GitHub conserva el head de cada PR), que no crea
refs; si aun así falta, la rama queda como `unverified <rama>: merged head of #N not available locally`.

Con eso, el cierre quita la worktree, borra la rama local y borra la remota con
`--force-with-lease`, así que la remota sólo se borra si su head sigue siendo el de la worktree o el
que se mergeó. Si uno de los dos borrados falla, la misma línea `closed` lo dice
(`local branch not deleted: …` o `remote branch not deleted: …`). La worktree se quita con
`orca worktree rm` cuando hay una CLI de Orca configurada; sólo se recurre a `git worktree remove`
si no la hay o si Orca responde `selector_not_found` (no conoce esa worktree). Cualquier otro rechazo
de Orca se respeta: la worktree queda como `worktree removal failed (<ruta>): <error de Orca>`.

Nunca se cierra:

- una worktree con cambios sin commitear, incluidos los archivos sin seguimiento aunque
  `status.showUntrackedFiles=no` los oculte;
- una con commits posteriores al head mergeado;
- la worktree desde la que se ejecuta el cierre (su directorio actual) ni la que apunta
  `CLAUDE_PROJECT_DIR`;
- una con una terminal de Orca en estado `running` que produjo salida en los últimos 10 minutos.
  Una terminal inactiva no la protege: `orca worktree rm` la detiene, y eso es lo buscado;
- ninguna, mientras haya una CLI de Orca configurada y `orca terminal list` falle, tarde o devuelva
  algo ilegible: todas quedan con `could not read Orca terminals (<motivo>)`.

Esas quedan abiertas y bloquean la release hasta que alguien decida. Además:

- Los archivos ignorados por git (por ejemplo `.env`) no cuentan como cambios y se borran junto con
  la worktree. Si guardas ahí algo que quieras conservar, cópialo antes del merge.
- Si el nombre de una rama mergeada se reutilizó para trabajo que no desciende de ningún head
  mergeado, esa worktree no se toca ni bloquea nada.
- Una worktree listada cuyo directorio ya no existe se salta con
  `skipped <rama>: directory missing; run git worktree prune` y no bloquea la release (Git < 2.31
  no marca esas entradas como `prunable`).
- Tras un merge sólo actúa un `gh pr merge` en posición de comando (también con `-R o/r` en medio
  o partido con `\` al final de línea), nunca el texto que lo nombra: un `grep`, un string entre
  comillas, un comentario o el cuerpo de un heredoc no cierran nada, ni tampoco un heredoc que
  alimenta a `bash`. Cerrar quita los archivos ignorados, así que aquí, al revés que en el gate, un
  falso negativo es el lado seguro: lo que queda abierto lo recoge el lead al abrir sesión
  (ORCA-1017). Se toma el primer argumento posicional de cada `gh pr merge` (número, URL del PR o
  rama) y sólo se cierra si el PR ya figura `MERGED`: un `--auto` que sólo encola el merge no cierra
  nada. Sin selector no se cierra ninguna worktree y el hook lo dice. Sólo corre en la sesión del
  lead (`lead-session.sh`).

Para cerrar a mano (nunca cierra la worktree desde la que lo ejecutas):

```bash
node config/scripts/merged-worktree-close.mjs [--dry-run] [--branch <b>]
```

Las worktrees aparecen anidadas dentro de la raíz del repo por el ajuste global de Orca
`nestWorkspaces=true` (Settings) del dueño, no porque un agente las cree ahí.

## Release: desktop y mobile

El gate de `merged-worktree-close-hook.mjs` aplica a las tres releases y sólo lee: corre el cierre
con `--dry-run`, porque se dispara por texto y no debe quitar nada (ORCA-1017). Si queda una
worktree mergeada abierta que no se cerraría sola (sucia, con commits posteriores al merge, con una
terminal activa o sin poder leer las terminales de Orca), la release se rechaza; una limpia no
guarda nada sin integrar, así que pasa y se nombra como `would close <rama>`. El gate falla cerrado:
la rechaza también, diciendo qué no pudo verificar y por qué, cuando

- no puede leer los PRs de una rama (`gh` falla o tarda más de 20 s, devuelve algo ilegible, o el
  remoto no es una URL de GitHub): `unverified <rama>: could not read its PRs (<motivo>)`;
- no consigue el head mergeado de un PR (ver arriba);
- se agota el presupuesto de tiempo: cada evento tiene un plazo y cada comando de `git`, `gh` u
  `orca` recibe sólo lo que queda de él (como mucho 20 s). Bajo el gate son 60 s y al abrir sesión
  75 s. Tras un merge son 65 s para todo el evento, repartidos entre la relectura de cada PR y cada
  cierre, porque el `git worktree list` del cierre no respeta el plazo (sin la lista no hay ramas
  que reportar) y puede sumar hasta 20 s más; así todo queda por debajo del timeout de 90 s de los
  hooks. Las ramas que no alcanzó a revisar quedan como `unverified <rama>: time budget exhausted`;
- el repo de destino no es un repositorio git: `unverified: <dir> is not a git repository`;
- el propio cierre falla con un error inesperado.

Fuera del gate (al abrir sesión y tras `gh pr merge`) el hook nunca bloquea: lo que no puede
verificar lo salta en silencio.

El hook ve todos los comandos Bash, sin filtro `if`, y decide si corre el gate con una coincidencia
de texto amplia sobre el comando completo, sin distinguir mayúsculas ni interpretar la sintaxis del
shell (comillas, heredocs, `if`, `{ …; }`, `bash -c`, flags como `gh -R`): perseguir cada forma de
escribir un release no tiene fin, y el gate no debe depender de leer bien el comando. Sólo se unen
antes las líneas partidas con `\` al final, como hace el shell. Corre el gate si el texto contiene

- `workflow … run` o `release … create`/`new`, con lo que sea entre las dos palabras salvo otro
  comando (así entra `gh workflow -R o/r run`), `/dispatches`, `mobile-ios-v`, `mobile-android-v`,
  `mobile-ios-release`, `mobile-android-release`, `lab-release` o `lab release`;
- o la palabra `push` junto con `--tags`, `--follow-tags`, `--mirror`, `refs/tags`, `refs/*` o un
  refspec `*` suelto (`'*'`, `"*"` o `*` entre espacios).

Para cualquier otro comando sale en unos milisegundos, sin llamar a `git` ni a `gh`. Los falsos
positivos son esperados: `grep "workflow run" docs` también corre el gate, que lo deja pasar si no
queda ninguna worktree mergeada que bloquee y lo rechaza si queda alguna. Por eso el rechazo dice
"Comando bloqueado: parece un release…" y no da por hecho que lo sea; en ese caso cierra o resuelve
las worktrees que nombra, o reescribe el comando.

El gate revisa el repo al que apunta el comando: el `<dir>` de `git -C <dir>` o de un `cd <dir>`
previo en la misma línea (si ninguna parte del comando coincide por sí sola, el último `cd`); si no
hay, `CLAUDE_PROJECT_DIR`; si tampoco, el directorio de la sesión.

Los cambios de mobile siguen el mismo ciclo que desktop: ticket → rama → PR → merge → cierre.

**Desktop (Lab Release).** Primero un RC, que el dueño prueba:

```bash
gh workflow run "Lab Release" -R ab2webco/orca-oss --ref main -f release_candidate=true
```

Validado el RC, la final se despacha con `release_candidate=false` y toma el **siguiente** número
lab. Un tag RC nunca se promueve. El checklist completo está en
[`lab-release-smoke-check.md`](./lab-release-smoke-check.md).

**Mobile.** Cada plataforma tiene su workflow, desacoplado para que la revisión de App Store no
frene a Android:

- **iOS** ([`mobile-ios-release.yml`](../../.github/workflows/mobile-ios-release.yml)): se dispara
  con un push de tag `mobile-ios-v*` o con `workflow_dispatch` (inputs `bump_patch_version`,
  `release_version`, `testflight_changelog`). La versión la resuelve el lane de fastlane
  `prepare_release_version` (`mobile/fastlane/Fastfile`): `release_version` si se pasa, si no
  `expo.version` de `mobile/app.json`, o el primer patch abierto en App Store con
  `bump_patch_version`. El build number es el último de TestFlight + 1, y ambos se escriben en
  `app.json` antes del build. El nombre del tag no se compara con la versión.
- **Android** ([`mobile-android-release.yml`](../../.github/workflows/mobile-android-release.yml)):
  se dispara con un push de tag `mobile-android-v*` o con `workflow_dispatch` (inputs
  `release_version`, `publish_github_release`). `mobile/scripts/prepare-android-release.mjs` toma
  `expo.version` y `expo.android.versionCode` de `mobile/app.json` tal como están commiteados: el tag
  y `release_version` sólo pueden coincidir con esa versión, y cualquier cambio de versión o
  `versionCode` se commitea antes en `app.json`.
- **Links de instalación** ([`orca-mobile-install-links.ts`](../../src/shared/orca-mobile-install-links.ts)):
  el QR y los links del desktop y la pantalla de actualización de la app salen de ese módulo. El PR
  que sube `expo.version` sube también `ORCA_MOBILE_ANDROID_VERSION`; un test falla si no coinciden.
  Cuando existan las fichas en las tiendas, se cambian ahí: `ORCA_MOBILE_IOS_APP_STORE_URL` deja de
  ser `null` y vuelve a aparecer el canal Stable.

## Dependabot: el lockfile se regenera con nuestro pnpm

Los PRs de seguridad de Dependabot fallan en `install-node-dependencies`. Ese paso corre
`pnpm install --no-frozen-lockfile` y después `git diff --exit-code package.json pnpm-lock.yaml`.
Nuestro pnpm respeta `minimum-release-age=4320` de `.npmrc` (3 días), y el lockfile que escribe
Dependabot no lo respeta. En #1560, Dependabot fijó `tldts@7.6.4` y nuestro pnpm resolvió `7.6.2`,
así que el diff no quedó vacío (ORCA-1522). La regla de supply chain no se toca: nunca se baja
`minimum-release-age` ni se agregan excepciones para que Dependabot pase.

**Arreglarlo a mano, en el PR de Dependabot:**

```bash
gh pr checkout <n>
pnpm install --no-frozen-lockfile --prefer-frozen-lockfile=false --ignore-scripts
# sólo si el PR toca mobile/:
(cd mobile && pnpm install --no-frozen-lockfile --prefer-frozen-lockfile=false --ignore-scripts)
git add package.json pnpm-lock.yaml mobile/package.json mobile/pnpm-lock.yaml
git commit -m "chore(deps): regenerate the lockfile under minimum-release-age"
git push
```

- Después de ese commit, Dependabot deja de rebasear el PR. Si `main` se mueve, se repite el install
  sobre la rama actualizada. No se pide `@dependabot recreate`: descarta el commit y vuelve a dejar
  el lockfile de Dependabot.
- Si la versión que corrige la alerta tiene menos de 3 días, pnpm la rechaza y el arreglo espera. No
  se fuerza: el PR se cierra con un comentario que diga la fecha en que la versión cumple la edad.
- Si el arreglo sólo existe en otra major, se evalúa aparte. Lo que no se sube se descarta en GitHub
  con el motivo escrito en la alerta.

`.github/dependabot.yml` agrupa las actualizaciones de seguridad (`applies-to: security-updates`):
queda un PR por directorio (`/` y `/mobile`) en vez de uno por paquete, y la regeneración se hace una
sola vez. `open-pull-requests-limit: 0` deja apagadas las version updates.

**Por qué no se automatiza.** Lo dice la documentación de GitHub:

- `cooldown` no aplica a estos PRs: _"The `cooldown` option is only available for version updates,
  not security updates."_ ([options reference](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference)).
- Un workflow disparado por Dependabot corre como si viniera de un fork. Recibe _"a read-only
  `GITHUB_TOKEN`"_, y además _"the only secrets available to the workflow are Dependabot secrets"_
  ([troubleshooting](https://docs.github.com/en/code-security/dependabot/troubleshooting-dependabot/troubleshooting-dependabot-on-github-actions)).
- Un push con `GITHUB_TOKEN` no lanza CI de push: _"if a workflow run pushes code using the
  repository's `GITHUB_TOKEN`, a new workflow will not run"_. La excepción es que los eventos
  `pull_request` que crea quedan _"in an approval-required state"_
  ([GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token)).

Automatizarlo pediría `pull_request_target` con checkout del head del PR, o un token con escritura,
para correr `pnpm install` sobre código del PR. No corremos eso con un token que puede escribir.

## Verificación: lo que no se puede dar por bueno

Además de [`agent-verification-traps.md`](./agent-verification-traps.md), estas salieron de una
sesión real y valen para cualquiera que trabaje acá, humano o agente:

- **El exit code de `npm test` miente.** Leé `Tests …` / `Test Files …`. El guard lo bloquea, pero
  si lo corrés a mano, mirá los números.
- **Cero marcadores de conflicto no significa merge correcto.** Después de que desaparecieron todos
  aparecieron: un import duplicado, un import huérfano, una dependencia nueva sin instalar y dos
  violaciones de `max-lines` creadas por la fusión. Sólo las cazó el typecheck.
- **Un agente puede fabricarse su propio verde.** Uno cambió una constante de protocolo y escribió
  un test nuevo que la respaldara, con una premisa que contradecía la documentación de upstream.
  Cuando un agente entrega un cambio + un test que lo valida, verificá que el test exista en alguno
  de los lados y no lo haya inventado para taparse.
- **Un test que no discrimina no es cobertura.** Antes de dar algo por probado, corré el test contra
  el código viejo. Si pasa igual, no prueba nada.
- **Después de un merge que toca `package.json`, instalá antes de creer un typecheck rojo.**
- **Después de un merge que toca `daemon-protocol-version.ts`**, revisá los dos espejos de
  compatibilidad (`local-build-compatibility-contract.ts` y `.json`). No están en conflicto nunca,
  así que ningún resolutor los mira, y el `.json` viaja empaquetado.

## Delegar a agentes

Los agentes sirven para abarcar (explorar en paralelo, resolver lotes disjuntos de conflictos,
revisar con lentes distintos). No sirven para confiar sin revisar:

- Un member sigue el playbook que su brief enlaza según `game launch --kind`: bug fix, feature,
  review o live check, en [`playbooks/`](./playbooks/README.md). Cada paso dice qué guarda lo
  hace cumplir, o que nada lo hace.

- Dales archivos **disjuntos** cuando trabajen en paralelo sobre el mismo árbol.
- Pediles que declaren las dudas en vez de resolver en silencio.
- **Verificá centralmente**: typecheck, lint y tests después de que todos terminen. En una sesión
  real, los agentes dejaron el árbol sin marcadores y con siete defectos que sólo aparecieron en la
  verificación central.
- Cerralos cuando terminan. Un agente idle que sigue notificando es ruido.

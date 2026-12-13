# Barra lateral y pestañas nuevas
<!-- sourceHash: 37ab13432cf1b2d1 -->

La barra lateral izquierda lista cada workspace de cada host, una línea por cada uno. El botón **+**
al final de la barra de pestañas abre terminales, agentes y, en un proyecto con líder, su equipo.

## Hosts y filas
<!-- sourceHash: fd9079190ae0550d -->

- Cada host es una fila del árbol con su nombre y cuántos de sus workspaces están activos, es decir,
  con un agente trabajando o esperando tu permiso. Tu propia máquina se llama **This computer** aquí y
  en todos los demás sitios donde Orca Lab nombra un host, salvo que la hayas renombrado.
- Cuando un host tiene un problema, el contador deja paso a **Update required**, **Authentication
  needed** o **Disconnected**.
- Los proyectos y las organizaciones cuelgan directamente de su host, y cada workspace es una fila.
- El líder y los miembros de un equipo se dibujan como filas de agente: un punto de estado, un icono
  de PR coloreado según su CI (o un icono de rama), el nombre y la antigüedad. El líder lleva una
  corona y su rama; sus miembros van debajo, y uno que te necesita muestra un signo de interrogación.

## Un workspace con un solo agente
<!-- sourceHash: d55ffccce8b6e650 -->

Un workspace con exactamente un agente vivo se dibuja como una sola fila: su estado, un icono de PR o
de rama, el nombre y la antigüedad, y después lo que el agente hace ahora: su pregunta mientras
espera, la herramienta mientras trabaja, su última respuesta al terminar o su prompt cuando está
inactivo. Una segunda línea suma el repo cuando las filas no se agrupan por proyecto, el host remoto
cuando ninguna cabecera de host lo nombra, el número de subagentes, y los puertos, la cuenta y el
modelo cuando **Card display** los muestra. Haz clic en la fila para ir al pane del agente. Dos o más
agentes, ningún agente o un host desconectado conservan la tarjeta habitual con su lista de agentes.

Pasa el puntero por la fila para ver su tarjeta de detalles. Empieza con los datos del agente, cada
uno solo cuando lo tiene: **State**, **Prompt**, **Now**, **Question**, **Model**, **Account**,
**Cache** (el tiempo que le queda a su caché de prompt), **PR** con su CI, **Ticket**, **Ports** y
**Notes**. **PR** y **Ticket** se abren en Orca Lab, salvo un ticket de Jira. Después siguen los
detalles y las acciones habituales del workspace. Cuando la tarjeta no cabe junto a la barra
lateral, se abre debajo de la fila.

## Agrupar y filtrar
<!-- sourceHash: 8c6c10149f37e096 -->

Abre **Workspace options** (el botón de controles deslizantes en la parte superior de la lista).

- **Group by** acepta **None**, **Status**, **PR** o **Project**. **Status** agrupa las filas en
  **Needs you**, **Working** e **Idle**; **PR** en **With PR** y **Without PR**. **Project order**
  (**Manual** o **Recent**) aparece mientras agrupas por proyecto.
- **Show** elige hosts y proyectos cuando tienes más de uno.
- **Filters** oculta los workspaces dormidos (opcionalmente salvo la rama por defecto), la rama por
  defecto, los workspaces creados por una automatización o por la CLI, los workspaces de otros
  clientes y los HEAD separados. El botón de opciones muestra cuántos filtros están activos.

Cuando los filtros ocultan algo, una línea bajo la lista dice cuántas filas están ocultas; **View
filters** en esa línea abre el mismo menú.

## Qué muestra una fila
<!-- sourceHash: 41bea3c49ae62925 -->

**Card layout** (**Detailed** o **Compact**) y **Show properties** en el mismo menú eligen qué lleva
cada fila.

Con **Settings > Experimental > New card style** activado, el menú muestra **Card display** en su
lugar, en tres grupos:

| Grupo  | Propiedades                                                                         | Activadas por defecto            |
| ------ | ----------------------------------------------------------------------------------- | -------------------------------- |
| Work   | GitHub issues, Linear issues, Jira issues, Plane work items, Pull request and checks, Notes | Todas menos Notes        |
| Agent  | Agent statuses, Account, Model and effort                                           | Agent statuses                   |
| Source | Branch name, Ports, Automation, Orca Lab CLI                                        | Ninguna                          |

Las marcas de estado y de no leído siempre se muestran. Si nunca cambiaste tus propiedades, pasan a
estos valores por defecto; un perfil que personalizaste conserva sus elecciones.

## El menú +
<!-- sourceHash: 23bd624c681bd48d -->

**+** (**New tab**) abre un menú que se lee de arriba abajo:

- Un campo de búsqueda de pestañas abiertas, archivos, URL y agentes.
- Una fila de iconos: **New Terminal** (y cada shell de Windows), **New Browser Tab**, los archivos
  Markdown y el emulador móvil, y al final un engranaje que abre los ajustes de atajos. Pasa el
  puntero o el foco por un icono para ver su nombre y su atajo; Izquierda y Derecha recorren la fila.
- **Team**, solo en un proyecto que tiene lead:
  - Con el lead en marcha: **Go to lead** abre la sesión del lead, y **Add member…** lista el To Do
    del proyecto con un selector **Member account**. Elegir un ticket pide al lead que inicie un
    miembro para él.
  - Con el lead cerrado pero guardado: **Reopen team** recupera al lead en su cuenta (pasa el puntero
    para ver cuál). **Start a new lead…** abre la lista de cuentas; elegir una pide confirmación y
    luego inicia un lead nuevo (`/orca-game:lead fresh`) en ella. **Retire saved lead…** pregunta
    antes y luego olvida la conversación guardada.
- Cada agente que Orca Lab detectó, y luego **Agent settings…**. La flecha junto a un agente elige la
  cuenta con la que arranca. **Claude Agent Teams** sale de esta lista mientras el proyecto tiene
  lead, para que no inicies un segundo.

El To Do de **Add member…** sale de cada tracker vinculado al proyecto: la entrada
`orchestratorGame.todo` de `orca.yaml`, el proyecto de Plane vinculado, la clave de Jira o Linear del
ticket del worktree y los issues de GitHub o GitLab del repositorio. Cada fuente recibe una parte
justa de la lista.

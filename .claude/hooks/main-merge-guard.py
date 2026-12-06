#!/usr/bin/env python3
"""Rechaza merges a `main` desde cualquier sesión, salvo el auto-merge que GitHub sólo
completa con los checks requeridos en verde."""

# Why: el python3 de macOS es 3.9 y ahí `str | None` revienta al importar; la guarda sale
# con 1 y Claude Code deja pasar el comando sin revisar (ORCA-884).
from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from command_text import gh_subcommand, program_name, simple_commands  # noqa: E402

PROTECTED_BRANCH = "main"
PROJECT_SLUG = "ab2webco/orca-oss"

# Why: si el comando ni menciona un merge, no hay nada que parsear ni que resolver.
# Sin `\b` al final: cubre `merge`, `merges` y `mergePullRequest` de una sola vez.
# `refs/heads/main` entra aparte: mover la ref por la API no dice "push" ni "merge".
MERGE_HINT = re.compile(r"\b(?:push|merge)|refs/heads/" + PROTECTED_BRANCH)

# Why: `git push -o ci.skip main` — la opción se come el valor siguiente, y si no se
# saltea, `ci.skip` se leería como refspec y `main` se perdería.
PUSH_VALUE_FLAGS = {"-o", "--push-option", "--receive-pack", "--exec"}

# Why: en este repo hay comandos que arrancan con opciones globales antes del
# subcomando (`git -c maintenance.auto=false fetch`). Mirar segment[1] a secas
# dejaría pasar `git -C otro/worktree push origin main`.
GIT_GLOBAL_VALUE_FLAGS = {"-C", "-c", "--git-dir", "--work-tree", "--namespace"}

PULL_MERGE_ENDPOINT = re.compile(r"pulls/\d+/merge")
GIT_REF_ENDPOINT = re.compile(r"git/refs(?:/heads)?/" + PROTECTED_BRANCH)
# Why: `gh api` sin flags de cuerpo es un GET. Leer la ref de `main` no la mueve.
MUTATING_API = re.compile(
    r"(?:^|\s)(?:-X|--method)[= ](?:PATCH|POST|PUT|DELETE)|(?:^|\s)(?:-f|-F|--field|--raw-field|--input)\b",
    re.IGNORECASE,
)

# Why: el check agregado de PR Checks. Lead y workers comparten la identidad de gh, así
# que lo único que no se puede saltear es que GitHub exija este check en `main` (ORCA-566).
REQUIRED_CHECK = "verify"
AUTO_MERGE_FLAGS = {"--auto", "--squash"}

REFUSAL = (
    "main-merge-guard (.claude/hooks/main-merge-guard.py) rechaza este merge a "
    "`{branch}`.\n\n"
    "{detail}\n\n"
    "Ningún agente mergea a `{branch}` directo desde la Bash tool: el PR #73 se mergeó "
    "solo teniendo escrito lo contrario. La única vía es `gh pr merge <n> --auto --squash`, "
    "que deja el merge en manos de GitHub hasta que el check requerido "
    f"`{REQUIRED_CHECK}` (tests y E2E cuando aplica) esté verde.\n\n"
    "Qué hacer en su lugar: un worker pushea la rama, abre o actualiza el PR y avisa al "
    "coordinador con el número. El lead verifica el PR y activa el auto-merge; no le "
    "pide el merge al dueño."
)


def deny(detail: str) -> None:
    json.dump(
        {
            "hookSpecificOutput": {
                "hookEventName": "PreToolUse",
                "permissionDecision": "deny",
                "permissionDecisionReason": REFUSAL.format(
                    branch=PROTECTED_BRANCH, detail=detail
                ),
            }
        },
        sys.stdout,
    )
    sys.exit(0)


def run(args: list[str], cwd: str | None) -> tuple[int, str]:
    try:
        done = subprocess.run(
            args, cwd=cwd or None, capture_output=True, text=True, timeout=12
        )
        return done.returncode, done.stdout.strip()
    except Exception:
        return 1, ""


def git_push_args(segment: list[str]) -> list[str] | None:
    """Args de `git push` salteando las opciones globales, o None si no es un push."""
    index = 1
    while index < len(segment):
        token = segment[index]
        if token in GIT_GLOBAL_VALUE_FLAGS:
            index += 2
            continue
        if token.startswith("-"):
            index += 1
            continue
        return segment[index + 1 :] if token == "push" else None
    return None


def is_own_remote(remote: str, cwd: str | None) -> bool:
    """`origin` y cualquier alias que apunte a la misma URL. Ante la duda, sí."""
    if remote == "origin":
        return True
    code, url = run(["git", "remote", "get-url", remote], cwd)
    if code != 0 or not url:
        # Why: un remoto que no resuelve puede ser una URL cruda del propio repo.
        return True
    code, origin_url = run(["git", "remote", "get-url", "origin"], cwd)
    return code != 0 or url == origin_url


def push_targets_protected(args: list[str], cwd: str | None) -> str | None:
    """Devuelve el porqué del rechazo, o None si el push no toca `main`."""
    positional: list[str] = []
    sweeping: str | None = None
    skip_next = False
    for arg in args:
        if skip_next:
            skip_next = False
            continue
        if arg in PUSH_VALUE_FLAGS:
            skip_next = True
            continue
        if arg in {"--all", "--mirror"}:
            sweeping = arg
            continue
        if arg.startswith("-"):
            continue
        positional.append(arg)

    remote = positional[0] if positional else "origin"
    refspecs = positional[1:] if positional else []

    if not is_own_remote(remote, cwd):
        return None

    if sweeping:
        return f"`git push {sweeping}` incluye `{PROTECTED_BRANCH}` entre las ramas que sube."

    if not refspecs:
        # Why: `git push` pelado sube la rama actual; sólo importa si es `main`.
        code, branch = run(["git", "branch", "--show-current"], cwd)
        if code == 0 and branch == PROTECTED_BRANCH:
            return f"Un `git push` sin refspec estando en `{PROTECTED_BRANCH}` sube `{PROTECTED_BRANCH}`."
        return None

    for refspec in refspecs:
        source, _colon, destination = refspec.lstrip("+").partition(":")
        target = (destination or source).removeprefix("refs/heads/")
        # Why: `git push origin HEAD` sin destino escribe la rama actual, y es la forma
        # más común de subir. Sin resolverla, `HEAD` parado en `main` pasaba derecho.
        if not destination and target in {"HEAD", "@"}:
            code, branch = run(["git", "branch", "--show-current"], cwd)
            target = branch if code == 0 else ""
        if target == PROTECTED_BRANCH:
            return f"El refspec `{refspec}` escribe `{PROTECTED_BRANCH}` en `{remote}`."
    return None


def pr_base_ref(args: list[str], cwd: str | None) -> str | None:
    """Base del PR que `gh pr merge` mergearía, o None si no se pudo resolver."""
    view = ["gh", "pr", "view"]
    selector_taken = False
    index = 0
    while index < len(args):
        arg = args[index]
        if arg in {"--repo", "-R"} and index + 1 < len(args):
            view += [arg, args[index + 1]]
            index += 2
            continue
        if arg.startswith("--repo="):
            view.append(arg)
        elif not arg.startswith("-") and not selector_taken:
            view.append(arg)
            selector_taken = True
        index += 1
    view += ["--json", "baseRefName", "--jq", ".baseRefName"]
    code, base = run(view, cwd)
    return base if code == 0 and base else None


def split_repo_flag(args: list[str]) -> tuple[list[str], str | None]:
    """The args without `-R`/`--repo`, and the repo the last one names (None when absent)."""
    rest: list[str] = []
    repo: str | None = None
    index = 0
    while index < len(args):
        arg = args[index]
        if arg in {"-R", "--repo"} and index + 1 < len(args):
            repo = args[index + 1]
            index += 2
            continue
        if arg.startswith("--repo="):
            repo = arg.partition("=")[2]
        elif arg.startswith("-R") and len(arg) > 2:
            repo = arg[2:]
        else:
            rest.append(arg)
        index += 1
    return rest, repo


def is_own_repo(repo: str) -> bool:
    """`ab2webco/orca-oss`, also as `HOST/owner/repo` or a URL: the repo this guard protects."""
    slug = re.sub(r"\.git$", "", repo.strip().rstrip("/")).split("/")[-2:]
    return "/".join(slug).lower() == PROJECT_SLUG


def is_auto_squash_merge(args: list[str]) -> bool:
    """Exactamente `<n> --auto --squash`, con `--match-head-commit <sha>` y `--repo` propio opcionales."""
    args, repo = split_repo_flag(args)
    # Why: el lead encola con `--repo ab2webco/orca-oss` desde el worktree primario (ORCA-1023).
    if repo is not None and not is_own_repo(repo):
        return False
    flags: set[str] = set()
    selectors: list[str] = []
    index = 0
    while index < len(args):
        arg = args[index]
        if arg == "--match-head-commit" and index + 1 < len(args):
            index += 2
            continue
        if arg.startswith("--match-head-commit="):
            pass
        elif arg.startswith("-"):
            flags.add(arg)
        else:
            selectors.append(arg)
        index += 1
    # Why: sin `--delete-branch`, que cierra los PRs apilados sobre esta rama.
    return flags == AUTO_MERGE_FLAGS and len(selectors) == 1 and selectors[0].isdigit()


def main_requires_check(cwd: str | None, repo: str | None) -> bool:
    """La ruleset activa de `main` exige `REQUIRED_CHECK`. Ante un error, no."""
    target = PROJECT_SLUG if repo is not None else "{owner}/{repo}"
    code, contexts = run(
        [
            "gh", "api", f"repos/{target}/rules/branches/{PROTECTED_BRANCH}",
            "--jq", '.[] | select(.type == "required_status_checks")'
            " | .parameters.required_status_checks[].context",
        ],
        cwd,
    )
    return code == 0 and REQUIRED_CHECK in contexts.splitlines()


def check_gh(words: list[str], cwd: str | None) -> None:
    raw = " ".join(words)
    path, args = gh_subcommand(words) or ([], [])
    if path == ["pr", "merge"]:
        base = pr_base_ref(args, cwd)
        if base is None:
            # Why: fallar cerrado. Un `gh pr view` que no responde no es permiso.
            deny(
                "No se pudo resolver la rama base de este PR, así que no hay forma de "
                f"descartar que sea `{PROTECTED_BRANCH}`."
            )
        if base != PROTECTED_BRANCH:
            return
        if not is_auto_squash_merge(args):
            deny(f"Este PR tiene base `{base}` y el comando no es `gh pr merge <n> --auto --squash`.")
        # Why: sin el check requerido, `--auto` sobre un PR limpio mergea en el acto.
        if not main_requires_check(cwd, split_repo_flag(args)[1]):
            deny(
                f"`{PROTECTED_BRANCH}` todavía no exige el check `{REQUIRED_CHECK}` en GitHub "
                "(o no se pudo leer su ruleset), así que `--auto` no esperaría a los tests."
            )
        return

    if words[1:2] == ["api"]:
        if "mergePullRequest" in raw:
            deny("La mutación `mergePullRequest` de la API GraphQL mergea el PR igual que la CLI.")
        if PULL_MERGE_ENDPOINT.search(raw) or re.search(r"/merges\b", raw):
            deny("Este `gh api` pega contra el endpoint de merge de la API REST.")
        if GIT_REF_ENDPOINT.search(raw) and MUTATING_API.search(raw):
            deny(
                f"Este `gh api` mueve `refs/heads/{PROTECTED_BRANCH}` directo por la API, "
                "que aterriza en la rama igual que un merge."
            )


def main() -> None:
    try:
        payload = json.load(sys.stdin)
    except Exception:
        sys.exit(0)

    command = (payload.get("tool_input") or {}).get("command") or ""
    if not MERGE_HINT.search(command):
        sys.exit(0)

    cwd = payload.get("cwd")
    # Why no exemption for the primary workspace: lead and workers share one gh identity, so the
    # guard holds for whoever runs the command (working-process.md, step 7; ORCA-1023).
    try:
        commands = simple_commands(command)
    except ValueError:
        # Why: comillas sin cerrar. No se puede leer el comando, y un comando ilegible
        # que nombra un merge se rechaza en vez de asumirse inocente.
        deny("No se pudo parsear el comando (comillas sin cerrar) para saber qué mergea.")
        return

    for _env, words in commands:
        program = program_name(words[0]) if words else ""
        if program == "git":
            push_args = git_push_args(words)
            if push_args is not None:
                reason = push_targets_protected(push_args, cwd)
                if reason:
                    deny(reason)
        elif program == "gh":
            check_gh(words, cwd)


main()

#!/usr/bin/env python3
"""Antes de mergear un PR, dice cuántas líneas propias suma cuando pasa de 400. Nunca niega.

Why una nota y no una parada: nació en ORCA-340, donde un PR de 1663 líneas pasó por cuatro
rondas de review sin converger, y negaba todo merge grande sin un receipt de review. Desde
ORCA-981 (2026-11-03) el dueño quiere que se mergee lo que está en verde: el único merge que
admite `main-merge-guard.py` es `gh pr merge <n> --auto --squash`, que GitHub aterriza sólo con
`verify` verde. Lo que quedaba de la negación sólo frenaba la cola del lead cuando no podía medir
(ORCA-1023), así que la guarda informa el tamaño y calla cuando no lo puede medir.
"""

# Why: macOS ships python3 3.9 at /usr/bin; `str | None` crashes there at import, the hook
# exits 1 and Claude Code runs the merge unchecked (ORCA-803).
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import NamedTuple

sys.path.insert(0, str(Path(__file__).resolve().parent))
from command_text import gh_subcommand, simple_commands  # noqa: E402

# Only a prefilter: the note is decided on the parsed command, never on this match.
PR_MERGE_HINT = re.compile(r"\bmerge\b")
THRESHOLD = 400

# Why duplicado y no importado: la fuente es .github/scripts/pr-test-loc-table.mjs y este
# hook es Python. Los dos casos compartidos están cubiertos por el test de al lado.
TEST_DIR_SEGMENT = re.compile(r"(?:^|/)(?:__tests__|e2e|tests)(?:/|$)", re.IGNORECASE)
TEST_FILENAME = re.compile(r"\.(?:test|spec|e2e)\.[^/]+$", re.IGNORECASE)
# Why aparte de los tests: son tablas de strings, no producto. Un rename mueve miles
# de líneas de catálogo que se revisan por muestreo y por el gate de localización,
# no leyéndolas — contarlas como código hace que la guarda mida otra cosa que la
# que dice medir. Ver ORCA-397.
DATA_PATH = re.compile(
    r"(?:^|/)(?:test-doubles/|src/renderer/src/i18n/locales/)", re.IGNORECASE
)
# Why: lockfiles are package-manager output, not hand-written code. ORCA-781.
LOCKFILES = frozenset(
    {
        "package-lock.json",
        "npm-shrinkwrap.json",
        "pnpm-lock.yaml",
        "yarn.lock",
        "bun.lock",
        "bun.lockb",
        "Cargo.lock",
        "Gemfile.lock",
        "composer.lock",
        "poetry.lock",
        "Pipfile.lock",
        "uv.lock",
        "go.sum",
        "pubspec.lock",
        "Podfile.lock",
        "flake.lock",
    }
)

CD_OPTIONS = {"-P", "-L", "-e", "-@", "--"}
# gh pr merge flags whose next argument is a value, not the PR selector.
MERGE_VALUE_FLAGS = {
    "-A",
    "--author-email",
    "-b",
    "--body",
    "-F",
    "--body-file",
    "-t",
    "--subject",
    "--match-head-commit",
}
PR_URL = re.compile(r"^https?://[^/]+/(?P<repo>[^/]+/[^/]+)/pull/(?P<number>\d+)")
REPO_SLUG = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")


class MergeCall(NamedTuple):
    """One `gh pr merge` with the directory and GH_REPO it runs under."""

    directory: str | None
    env_repo: str | None
    args: list[str]


def is_test_path(path: str) -> bool:
    normalized = path.replace("\\", "/")
    return bool(TEST_DIR_SEGMENT.search(normalized) or TEST_FILENAME.search(normalized))


def is_data_path(path: str) -> bool:
    return bool(DATA_PATH.search(path.replace("\\", "/")))


def is_lockfile(path: str) -> bool:
    return Path(path.replace("\\", "/")).name in LOCKFILES


def note(message: str) -> None:
    json.dump({"systemMessage": message}, sys.stdout)
    sys.exit(0)


def run(args: list[str], cwd: str | None, timeout: int = 20) -> tuple[int, str]:
    try:
        done = subprocess.run(args, capture_output=True, text=True, timeout=timeout, cwd=cwd)
        return done.returncode, done.stdout.strip()
    except Exception:
        return 1, ""


def cd_target(args: list[str], current: str | None) -> str | None:
    """Directory a `cd` leaves the shell in, or None when it cannot be known statically."""
    targets = [arg for arg in args if arg not in CD_OPTIONS]
    if current is None or len(targets) > 1:
        return None
    if not targets:
        return str(Path.home())
    target = targets[0]
    # Why: a shell variable or command substitution would have to be expanded to know the dir.
    if target == "-" or "$" in target or "`" in target:
        return None
    return os.path.normpath(os.path.join(current, os.path.expanduser(target)))


def merge_calls(command: str, cwd: str) -> list[MergeCall]:
    calls: list[MergeCall] = []
    directory: str | None = cwd
    for env, words in simple_commands(command):
        if words[:1] == ["cd"]:
            directory = cd_target(words[1:], directory)
            continue
        path, args = gh_subcommand(words) or ([], [])
        if path == ["pr", "merge"]:
            calls.append(MergeCall(directory, env.get("GH_REPO"), args))
    return calls


def parse_merge_args(args: list[str]) -> tuple[str | None, str | None]:
    """The PR selector and the -R value of a `gh pr merge` argument list."""
    selector: str | None = None
    repo: str | None = None
    index = 0
    while index < len(args):
        arg = args[index]
        if arg in {"-R", "--repo"}:
            repo = args[index + 1] if index + 1 < len(args) else ""
            index += 2
            continue
        if arg.startswith("--repo="):
            repo = arg.partition("=")[2]
        elif arg.startswith("-R"):
            repo = arg[2:]
        elif arg in MERGE_VALUE_FLAGS:
            index += 2
            continue
        elif not arg.startswith("-") and selector is None:
            selector = arg
        index += 1
    return selector, repo


def repo_slug(value: str) -> str | None:
    """owner/repo from `owner/repo`, `HOST/owner/repo` or a repo URL, or None."""
    tail = value.strip().rstrip("/").removesuffix(".git").split("/")
    slug = "/".join(tail[-2:])
    return slug if REPO_SLUG.match(slug) else None


def directory_repo(directory: str | None) -> str | None:
    """The repo gh resolves for this checkout, which is the one `gh pr merge` acts on there."""
    if directory is None:
        return None
    code, out = run(
        ["gh", "repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"], directory
    )
    return repo_slug(out) if code == 0 else None


def pr_number(repo: str, directory: str) -> str | None:
    """Number of the PR on the current branch of `directory`, looked up in `repo`."""
    code, out = run(
        ["gh", "pr", "view", "-R", repo, "--json", "number", "-q", ".number"], directory
    )
    return out if code == 0 and out.isdigit() else None


def authored_additions(number: str, repo: str, directory: str | None) -> int | None:
    # Why `gh api --paginate` y no `gh pr view --json files`: ese corta en 100
    # entradas sin decirlo, así que un PR ancho se reporta por su primera página.
    # Medido en #293: 100 de 1021 archivos, 432 líneas en vez de 1847 — la guarda
    # subcontaba justo la clase de PR que existe para frenar. ORCA-411.
    #
    # Why 90s y no los 20 de run(): son ~11 páginas para 1021 archivos. El costo de
    # rate limit se paga una vez por intento de merge, que es raro; a cambio, el
    # número es del PR y no de su primer pedazo.
    code, out = run(
        [
            "gh",
            "api",
            "--paginate",
            f"repos/{repo}/pulls/{number}/files",
            "--jq",
            ".[] | [.filename, (.additions|tostring)] | @tsv",
        ],
        directory,
        timeout=90,
    )
    # Sin lista no hay medición ni nota. No caer a la fuente truncada: un número
    # menor que el real es peor que ninguno.
    if code != 0 or not out:
        return None
    total = 0
    for line in out.splitlines():
        path, _, additions = line.partition("\t")
        if not path or is_test_path(path) or is_data_path(path) or is_lockfile(path):
            continue
        try:
            total += int(additions or 0)
        except ValueError:
            return None
    return total


def size_note(call: MergeCall) -> str | None:
    """The size of the PR this merge lands when it passes the threshold, else None."""
    selector, flag = parse_merge_args(call.args)
    url = PR_URL.match(selector or "")
    # Why: a branch selector cannot be mapped to a number without a lookup that may hit another PR.
    if selector is not None and not url and not selector.isdigit():
        return None
    explicit = url.group("repo") if url else flag if flag is not None else call.env_repo
    repo = repo_slug(explicit) if explicit is not None else directory_repo(call.directory)
    if repo is None:
        return None
    number = url.group("number") if url else selector
    if number is None and call.directory is not None:
        number = pr_number(repo, call.directory)
    added = authored_additions(number, repo, call.directory) if number else None
    if added is None or added <= THRESHOLD:
        return None
    return (
        f"review: el PR #{number} suma {added} líneas propias (sin tests, datos ni lockfiles), "
        f"por encima de {THRESHOLD}; el merge queue lo aterriza sólo con `verify` verde."
    )


def main() -> None:
    try:
        payload = json.load(sys.stdin)
    except Exception:
        sys.exit(0)

    command = (payload.get("tool_input") or {}).get("command") or ""
    if not PR_MERGE_HINT.search(command):
        sys.exit(0)
    try:
        calls = merge_calls(command, payload.get("cwd") or os.getcwd())
    except ValueError:
        sys.exit(0)
    notes = [message for message in map(size_note, calls) if message]
    if notes:
        note("\n".join(notes))
    sys.exit(0)


if __name__ == "__main__":
    main()

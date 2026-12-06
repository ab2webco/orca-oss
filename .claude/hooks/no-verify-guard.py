#!/usr/bin/env python3
"""Refuses a `git commit` or `git push` that skips the repo's Git hooks.

Why: `.husky/pre-commit` runs lint-staged, and nothing stopped an agent from skipping it with
`--no-verify`, `-n`, `HUSKY=0` or a `core.hooksPath` override (ORCA-1512). A deny decision holds
in bypass-permissions mode, like main-merge-guard's.
"""

# Why: macOS python3 is 3.9, where `str | None` crashes at import and the command runs unchecked.
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from command_text import program_name, simple_commands, strip_heredocs  # noqa: E402

PROJECT_DIR = Path(__file__).resolve().parents[2]
GIT_HINT = re.compile(r"git", re.IGNORECASE)
ASSIGNMENT = re.compile(r"^(?:\$env:)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$", re.IGNORECASE | re.DOTALL)
DECLARE_COMMANDS = {"export", "set", "setx", "declare", "typeset", "local", "readonly"}
CONFIG_READS = {"--get", "--get-all", "--get-regexp", "--list", "-l", "get", "list"}
GIT_GLOBAL_VALUE_FLAGS = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env"}
# Why: a value flag eats the next word, so `git commit -m -n` is a message, not `-n`.
COMMIT_VALUE_FLAGS = {
    "-m", "-F", "-C", "-c", "-t", "--message", "--file", "--author", "--date",
    "--reuse-message", "--reedit-message", "--fixup", "--squash", "--template",
    "--cleanup", "--trailer", "--pathspec-from-file",
}
# Why the cluster stop set: in `-am msg` or `-mn`, every letter after one of these is its value.
COMMIT_CLUSTER_VALUE = set("mFCctuS")
PUSH_VALUE_FLAGS = {"-o", "--push-option", "--receive-pack", "--exec", "--repo"}
HOOKS_PATH = "core.hookspath"

SKIPPED_HOOKS = {"commit": ("pre-commit", "commit-msg"), "push": ("pre-push",)}


def declared(words: list[str]) -> list[tuple[str, str]]:
    """Assignments a command makes itself: `export HUSKY=0`, `set X=1`, PowerShell's `$env:X = 1`."""
    if words[0].lower().startswith("$env:") and words[1:2] == ["="] and len(words) > 2:
        return [(words[0][5:], words[2])]
    if program_name(words[0]) not in DECLARE_COMMANDS:
        return []
    return [m.groups() for m in map(ASSIGNMENT.match, words[1:]) if m]


def git_subcommand(words: list[str]) -> tuple[str, list[str], list[str]] | None:
    """(subcommand, its args, the global `-c`/`--config-env` values) for a `git …` segment."""
    configs: list[str] = []
    index = 1
    while index < len(words):
        word = words[index]
        if word in GIT_GLOBAL_VALUE_FLAGS:
            if word in {"-c", "--config-env"} and index + 1 < len(words):
                configs.append(words[index + 1])
            index += 2
            continue
        if word.startswith(("-c", "--config-env=")) and len(word) > 2 and word != "-c":
            configs.append(word.split("=", 1)[1] if word.startswith("--") else word[2:])
            index += 1
            continue
        if word.startswith("-"):
            index += 1
            continue
        return word, words[index + 1 :], configs
    return None


def is_no_verify(word: str) -> bool:
    # Why the prefix: git takes an unambiguous abbreviation, and `--no-veri` is already one.
    return len(word) >= len("--no-veri") and "--no-verify".startswith(word)


def commit_skips_hooks(args: list[str]) -> str | None:
    index = 0
    while index < len(args):
        word = args[index]
        if word == "--":
            return None
        if is_no_verify(word):
            return word
        if word in COMMIT_VALUE_FLAGS:
            index += 2
            continue
        if word.startswith("-") and not word.startswith("--"):
            for position, char in enumerate(word[1:], start=1):
                if char == "n":
                    return "-n"
                if char in COMMIT_CLUSTER_VALUE:
                    # Why not u/S: their value is optional and only ever attached.
                    if position == len(word) - 1 and char not in "uS":
                        index += 1
                    break
        index += 1
    return None


def push_skips_hooks(args: list[str]) -> str | None:
    # Why no `-n`: for push it is --dry-run, which runs nothing and skips nothing.
    index = 0
    while index < len(args):
        word = args[index]
        if word == "--":
            return None
        if is_no_verify(word):
            return word
        index += 2 if word in PUSH_VALUE_FLAGS else 1
    return None


def scan(command: str) -> tuple[list[str], list[str], set[str]]:
    """(hook-skipping flags, environment or config overrides, `commit`/`push` seen)."""
    flags: list[str] = []
    overrides: list[str] = []
    actions: set[str] = set()
    try:
        commands = simple_commands(command)
    except ValueError:
        # Why fail closed: an unreadable command that names the flag gets no benefit of the doubt.
        if re.search(r"--no-verify|husky=0|hookspath", command, re.IGNORECASE):
            return ["an unparsable command naming a hook bypass"], [], {"commit"}
        return flags, overrides, actions
    for env, words in commands:
        for name, value in list(env.items()) + (declared(words) if words else []):
            if (name.upper() == "HUSKY" and value.strip() == "0") or HOOKS_PATH in (
                f"{name}={value}".lower()
            ):
                overrides.append(f"{name}={value}")
        if not words or program_name(words[0]) != "git":
            continue
        parsed = git_subcommand(words)
        if not parsed:
            continue
        sub, args, configs = parsed
        overrides += [c for c in configs if c.lower().startswith(HOOKS_PATH)]
        lowered = [a.lower() for a in args]
        if sub == "config" and HOOKS_PATH in lowered and not CONFIG_READS & set(lowered):
            overrides.append(f"git config {' '.join(args)}")
        elif sub in {"commit", "push"}:
            actions.add(sub)
            flag = commit_skips_hooks(args) if sub == "commit" else push_skips_hooks(args)
            if flag:
                flags.append(f"git {sub} {flag}")
    return flags, overrides, actions


def skipped_hooks(actions: set[str]) -> str:
    names = [name for action in sorted(actions) for name in SKIPPED_HOOKS[action]]
    present = []
    for name in names:
        path = PROJECT_DIR / ".husky" / name
        if path.is_file():
            lines = [
                line.strip()
                for line in path.read_text(encoding="utf-8", errors="replace").splitlines()
                if line.strip() and not line.lstrip().startswith("#")
            ]
            present.append(f"`.husky/{name}` (`{'; '.join(lines)}`)" if lines else f"`.husky/{name}`")
    if present:
        return ", ".join(present)
    return "the " + "/".join(names) + " hook"


def deny(reason: str) -> None:
    json.dump(
        {
            "hookSpecificOutput": {
                "hookEventName": "PreToolUse",
                "permissionDecision": "deny",
                "permissionDecisionReason": reason,
            }
        },
        sys.stdout,
    )
    sys.exit(0)


def main() -> None:
    try:
        payload = json.load(sys.stdin)
    except Exception:
        sys.exit(0)
    command = strip_heredocs((payload.get("tool_input") or {}).get("command") or "")
    if not GIT_HINT.search(command):
        sys.exit(0)
    flags, overrides, actions = scan(command)
    if not actions or not (flags or overrides):
        sys.exit(0)
    found = ", ".join(f"`{item}`" for item in flags + overrides)
    deny(
        f"no-verify-guard (.claude/hooks/no-verify-guard.py) refuses this command: {found} "
        f"would skip {skipped_hooks(actions)}.\n\n"
        "Run the same command without it and let the hook run. If the hook fails, fix what it "
        "reports. If the hook itself is broken, stop and tell your lead with its output, or "
        "open a ticket for it."
    )


main()

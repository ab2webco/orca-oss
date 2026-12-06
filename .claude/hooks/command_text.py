"""Normaliza el texto de un comando de Bash antes de que una guarda lo analice.

Why: el cuerpo de un heredoc es un dato, no el comando. Analizarlo como si fuera
el comando produjo cuatro bloqueos falsos en una sesión (ORCA-362): escribir un
documento cuyo texto decía "push notifications" activó `main-merge-guard`, y el
cuerpo de un PR de release que *lista* sus tickets hizo que `board-state-guard`
atribuyera el PR al primero mencionado.

Todas las guardas de Bash leen el comando con `simple_commands`, para que una forma que
una guarda reconoce no se le escape a otra (ORCA-1023).
"""

# Why: macOS python3 is 3.9, where `str | None` crashes at import and the guard runs nothing.
from __future__ import annotations

import re
import shlex
from typing import Dict, List, NamedTuple, Optional, Tuple

# `<<EOF`, `<<-EOF`, `<<'EOF'`, `<<"EOF"`, y el delimitador de cierre en su
# propia línea. El cuerpo se reemplaza por un marcador para que la forma del
# comando —la redirección— siga siendo legible por la guarda.
_HEREDOC = re.compile(
    r"<<-?\s*(?P<q>['\"]?)(?P<tag>[A-Za-z_][A-Za-z0-9_]*)(?P=q)(?P<rest>[^\n]*?)\r?\n"
    r".*?"
    r"^\s*(?P=tag)\s*$",
    re.DOTALL | re.MULTILINE,
)


def strip_heredocs(command: str) -> str:
    """El comando sin los cuerpos de sus heredocs."""
    # Why keep `rest`: the opener line goes on after the tag (`> file`, `&& gh ...`).
    return _HEREDOC.sub(lambda m: "<<HEREDOC" + m.group("rest"), command)


# Longest first, so `>>` is not read as `>` followed by a target starting with `>`.
_REDIRECT_OPS = ("&>>", "<<<", "<<-", "&>", ">>", ">&", ">|", "<&", "<>", "<<", ">", "<")
_WORD_END = set(" \t\n;&|()<>")


def strip_redirections(command: str) -> str:
    """The command without its unquoted redirections (`2>&1`, `>file`, `&>/dev/null`).

    Why: a redirect is the shell's, not the program's; read as arguments, `2>&1` made the
    lead's queue command look like it named three PRs (ORCA-987).
    """
    out: list[str] = []
    word_start = 0
    quote = ""
    i = 0
    while i < len(command):
        char = command[i]
        if quote:
            out.append(char)
            if char == "\\" and quote == '"' and i + 1 < len(command):
                out.append(command[i + 1])
                i += 1
            elif char == quote:
                quote = ""
            i += 1
            continue
        if char == "\\" and i + 1 < len(command):
            out.append(command[i : i + 2])
            i += 2
            continue
        if char in "'\"":
            quote = char
            out.append(char)
            i += 1
            continue
        op = next((o for o in _REDIRECT_OPS if command.startswith(o, i)), None)
        # `<(` and `>(` are process substitution, not a redirect.
        if op is None or command.startswith("(", i + len(op)):
            if char in _WORD_END:
                word_start = len(out) + 1
            out.append(char)
            i += 1
            continue
        # Why only a whole word of digits: `2>&1` names fd 2, `885 >&2` keeps 885 as an argument.
        prefix = "".join(out[word_start:])
        if prefix.isdigit():
            del out[word_start:]
        i += len(op)
        while i < len(command) and command[i] in " \t":
            i += 1
        target_quote = ""
        while i < len(command) and (target_quote or command[i] not in _WORD_END):
            if target_quote:
                if command[i] == target_quote:
                    target_quote = ""
            elif command[i] in "'\"":
                target_quote = command[i]
            elif command[i] == "\\":
                i += 1
            i += 1
        out.append(" ")
        word_start = len(out)
    return "".join(out)


class SimpleCommand(NamedTuple):
    """One command the shell would run: its `NAME=value` prefixes and its words from the program on."""

    env: Dict[str, str]
    words: List[str]


_SEPARATORS = set(";&|()`\n")
# Why: inside double quotes a backslash escapes only these; `"C:\Program Files"` keeps its backslash.
_DOUBLE_QUOTE_ESCAPES = set('$`"\\\n')
_ASSIGNMENT = re.compile(r"^(?:\$env:)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$", re.IGNORECASE | re.DOTALL)
# Why: after `then`, `do` or `!` the next word is a command; `if` and `while` open one too.
_RESERVED = {"if", "then", "else", "elif", "do", "while", "until", "!", "{"}
_ENV_VALUE_FLAGS = {"-u", "--unset", "-C", "--chdir", "-S", "--split-string"}
_WRAPPER_VALUE_FLAGS = {
    "exec": set(),
    "builtin": set(),
    "time": set(),
    "nohup": set(),
    "xargs": {"-I", "-n", "-P", "-L", "-d", "-E", "-s", "-a"},
    "nice": {"-n", "--adjustment"},
    "timeout": {"-s", "--signal", "-k", "--kill-after"},
    "sudo": {"-u", "--user", "-g", "--group", "-h", "--host", "-p", "--prompt", "-C", "-D",
             "--chdir", "-r", "--role", "-t", "--type", "-T", "--command-timeout", "-U"},
}
_POSIX_SHELLS = {"bash", "sh", "zsh", "dash", "ksh"}
_WINDOWS_SCRIPT_FLAGS = {"cmd": {"/c", "/k"}, "powershell": {"-command", "-c"}, "pwsh": {"-command", "-c"}}
_WSL_VALUE_FLAGS = {"-d", "--distribution", "-u", "--user", "--cd"}
# Why a cap: each wrapper level reparses a string, and a guard must answer in time.
_MAX_NESTING = 3


def program_name(word: str) -> str:
    """`/usr/bin/git`, `git.exe` and `"C:\\…\\Git.exe"` all name `git`."""
    name = re.split(r"[\\/]", word)[-1].lower()
    return name[:-4] if name.endswith(".exe") else name


def split_commands(command: str) -> List[List[str]]:
    """The word lists of a shell line, quotes removed; unquoted ; & | ( ) ` and newlines end a command.

    Heredoc bodies, redirections and `#` comments are dropped. Raises ValueError on an open quote.
    """
    text = strip_redirections(strip_heredocs(command))
    commands: List[List[str]] = []
    words: List[str] = []
    word: Optional[str] = None
    quote = ""
    i = 0
    while i < len(text):
        char = text[i]
        nxt = text[i + 1] if i + 1 < len(text) else ""
        if quote == "'":
            if char == "'":
                quote = ""
            else:
                word += char
        elif quote == '"':
            if char == '"':
                quote = ""
            elif char == "\\" and nxt in _DOUBLE_QUOTE_ESCAPES and nxt:
                word += "" if nxt == "\n" else nxt
                i += 1
            else:
                word += char
        elif char in "'\"":
            quote = char
            word = word or ""
        elif char == "\\" and nxt:
            if nxt != "\n":
                word = (word or "") + nxt
            i += 1
        elif char == "#" and word is None:
            # Why only at a word start: `a#b` is a word, and a comment ends at the newline, not later.
            while i + 1 < len(text) and text[i + 1] != "\n":
                i += 1
        elif char in _SEPARATORS or char.isspace():
            if word is not None:
                words.append(word)
                word = None
            if char in _SEPARATORS and words:
                commands.append(words)
                words = []
        else:
            word = (word or "") + char
        i += 1
    if quote:
        raise ValueError("unterminated quote")
    if word is not None:
        words.append(word)
    if words:
        commands.append(words)
    return commands


def _skip_flags(words: List[str], start: int, value_flags: set) -> int:
    i = start
    while i < len(words) and words[i].startswith("-"):
        if words[i] == "--":
            return i + 1
        i += 2 if words[i] in value_flags else 1
    return i


def _program_words(words: List[str], env: Dict[str, str]) -> List[str]:
    """The words from the program on, moving `X=1` prefixes into `env` and dropping wrappers."""
    while words:
        match = _ASSIGNMENT.match(words[0])
        name = program_name(words[0])
        if match:
            env[match.group(1)] = match.group(2)
            words = words[1:]
        elif words[0] in _RESERVED:
            words = words[1:]
        elif name == "env":
            i = 1
            while i < len(words) and (words[i].startswith("-") or _ASSIGNMENT.match(words[i])):
                found = _ASSIGNMENT.match(words[i])
                if found:
                    env[found.group(1)] = found.group(2)
                i += 2 if words[i] in _ENV_VALUE_FLAGS else 1
            words = words[i:]
        elif words[0] == "command":
            # Why: `command -v gh` only looks the program up.
            if words[1:2] in (["-v"], ["-V"]):
                return []
            words = words[2:] if words[1:2] == ["-p"] else words[1:]
        elif name in _WRAPPER_VALUE_FLAGS:
            i = _skip_flags(words, 1, _WRAPPER_VALUE_FLAGS[name])
            # Why +1: `timeout` takes its duration before the program.
            words = words[i + 1 :] if name == "timeout" else words[i:]
        else:
            return words
    return words


def _wrapped_script(words: List[str]) -> Optional[List[str]]:
    """The script a shell wrapper runs (`bash -c '…'`, `cmd /c …`, `pwsh -Command …`, `wsl …`)."""
    name = program_name(words[0])
    if name in _POSIX_SHELLS:
        i = 1
        while i < len(words) and words[i][:1] in "-+":
            if re.match(r"^-[A-Za-z]*c[A-Za-z]*$", words[i]):
                # Why only the next word: after `bash -c '<script>'` the rest are $0, $1.
                return words[i + 1 : i + 2]
            i += 2 if words[i] in {"-o", "+o"} else 1
        return None
    if name in _WINDOWS_SCRIPT_FLAGS:
        flags = _WINDOWS_SCRIPT_FLAGS[name]
        starts = [i for i, word in enumerate(words) if word.lower() in flags]
        return words[starts[0] + 1 :] if starts else None
    if name == "wsl":
        return words[_skip_flags(words, 1, _WSL_VALUE_FLAGS) :]
    return None


def simple_commands(command: str, _depth: int = 0) -> List[SimpleCommand]:
    """Every command a shell line runs, wrappers and `bash -c` scripts opened.

    A bare assignment (`HUSKY=0;`) is a command with empty `words`. Raises ValueError on an open quote.
    """
    out: List[SimpleCommand] = []
    for raw in split_commands(command):
        env: Dict[str, str] = {}
        words = _program_words(raw, env)
        script = _wrapped_script(words) if words and _depth < _MAX_NESTING else None
        if script:
            # Why re-quote: `cmd /c git commit -m "a b"` arrives split, and the message is one word.
            text = script[0] if len(script) == 1 else shlex.join(script)
            out.extend(simple_commands(text, _depth + 1))
        else:
            out.append(SimpleCommand(env, words))
    return out


def gh_subcommand(words: List[str]) -> Optional[Tuple[List[str], List[str]]]:
    """For `gh [-R o/r] pr [-R o/r] merge …`: (["pr", "merge"], every other argument), else None.

    Why: gh accepts `-R` before the subcommand, so `gh pr -R o/r merge 5` merges like `gh pr merge 5`.
    """
    if not words or program_name(words[0]) != "gh":
        return None
    path: List[str] = []
    args: List[str] = []
    i = 1
    while i < len(words) and len(path) < 2:
        word = words[i]
        if word in {"-R", "--repo"} and i + 1 < len(words):
            args += words[i : i + 2]
            i += 2
            continue
        if word.startswith("-"):
            args.append(word)
        else:
            path.append(word)
        i += 1
    return (path, args + words[i:]) if len(path) == 2 else None

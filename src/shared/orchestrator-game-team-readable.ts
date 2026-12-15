/** A Team thread post's words as the person reads them: no commit SHAs, no repo paths (ORCA-1754). */

// Why both a digit and a letter: a plain number or a word made of a-f is no commit.
const SHA = /^(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}$/i
// Why the lead word too: "at 7e6cbaf" or "head 7e6cbaf" reads wrong once the SHA is gone.
const SHA_RUN = /(?:\s*\b(?:head|commit|sha|at|on)\s+)?(\(\s*)?`?\b([0-9a-f]{7,40})\b`?(\s*\))?/gi
// Why a folder in it: a bare name like README.md already reads as a file name, not a path.
const PATH = /(`?)((?:\.{0,2}\/)?(?:[\w@.-]+\/)+([\w@-]+(?:\.[\w-]+)+))(?::\d+(?::\d+)?)?\1/g

// Why: a link's target keeps its SHA and path, or the link stops working.
const URL_RUN = /(\bhttps?:\/\/\S+|\]\([^)]*\))/

function readableLine(line: string): string {
  // Why the indent as written: it nests a Markdown list; a dropped first word must not add to it.
  const indent = /^\s*/.exec(line)?.[0] ?? ''
  const words = line
    .slice(indent.length)
    .split(URL_RUN)
    .map((part, index) => (index % 2 === 1 ? part : readableWords(part)))
    .join('')
    .replace(/(\S) {2,}/g, '$1 ')
    .trim()
  return words ? indent + words : ''
}

function readableWords(words: string): string {
  return words
    .replace(SHA_RUN, (whole, open: string | undefined, sha: string, close: string | undefined) =>
      SHA.test(sha) && Boolean(open) === Boolean(close) ? '' : whole
    )
    .replace(PATH, (_whole, tick: string, _path: string, name: string) => `${tick}${name}${tick}`)
    .replace(/(\S) +([,.;:!?])(?=\s|$)/g, '$1$2')
}

/** The text with commit SHAs dropped and paths cut to their file name; code blocks stay as written. */
export function gameTeamReadableText(text: string): string {
  let fenced = false
  return text
    .split('\n')
    .map((line) => {
      if (/^\s*(?:```|~~~)/.test(line)) {
        fenced = !fenced
        return line
      }
      return fenced ? line : readableLine(line)
    })
    .join('\n')
}

/** Whether a subject is Orca's or an agent's own bookkeeping: a reply line, a SHA, a path. */
export function isGameTeamInternalSubject(subject: string): boolean {
  const trimmed = subject.trim()
  return /^(?:re|fwd?):/i.test(trimmed) || gameTeamReadableText(trimmed) !== trimmed
}

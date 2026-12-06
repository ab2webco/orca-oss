// Spanish (and future) translations of the synced docs. A translation lives next to its
// source under an `es/` folder and records, per section, the hash of the English text it was
// made from, so a test can tell a missing or stale translation from a current one.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import GithubSlugger from 'github-slugger'

export const LOCALES = ['es']

const REPO_DIR = fileURLToPath(new URL('../../', import.meta.url))
const DOC_ROOTS = ['docs/user/', 'docs/reference/']

function normalize(text) {
  return text.replace(/\r\n/g, '\n')
}

export function translationPath(repoPath, locale) {
  const root = DOC_ROOTS.find((prefix) => repoPath.startsWith(prefix))
  if (!root) {
    throw new Error(`${repoPath} is not under ${DOC_ROOTS.join(' or ')}`)
  }
  return `${root}${locale}/${repoPath.slice(root.length)}`
}

export function isTranslationPath(repoPath) {
  return DOC_ROOTS.some((root) =>
    LOCALES.some((locale) => repoPath.startsWith(`${root}${locale}/`))
  )
}

export function sourceHash(text) {
  return createHash('sha256').update(normalize(text)).digest('hex').slice(0, 16)
}

// A translation records, under each heading, the hash of the English section it was made from.
const STAMP = /^<!-- sourceHash: ([0-9a-f]+) -->$/

// Headings and fenced blocks outside fences, in order; the translation must keep both.
export function docOutline(markdown) {
  const headings = []
  const fences = []
  let fence = null
  let block = []
  normalize(markdown)
    .split('\n')
    .forEach((line, index) => {
      const marker = /^\s*(```+|~~~+)/.exec(line)
      if (fence) {
        block.push(line)
        if (marker && marker[1].startsWith(fence)) {
          fences.push(block.join('\n'))
          fence = null
        }
        return
      }
      if (marker) {
        fence = marker[1]
        block = [line]
        return
      }
      const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
      if (heading) {
        headings.push({ level: heading[1].length, text: heading[2], index })
      }
    })
  return { headings, fences }
}

// One section per heading, so parallel edits to different sections touch different stamps;
// text above the first heading belongs to the first section.
function docSections(markdown) {
  const lines = normalize(markdown).split('\n')
  const { headings } = docOutline(markdown)
  const sections = (headings.length > 0 ? headings : [null]).map((heading, i) => ({
    heading,
    lines: lines.slice(i === 0 ? 0 : heading.index, headings[i + 1]?.index ?? lines.length)
  }))
  return { lines, sections }
}

function sectionHashes(markdown) {
  return docSections(markdown).sections.map(({ lines }) => sourceHash(lines.join('\n').trimEnd()))
}

export function parseTranslation(text) {
  const { lines, sections } = docSections(text)
  return {
    sections: sections.map(({ heading, lines: own }) => ({
      heading,
      recorded: own.map((line) => STAMP.exec(line)?.[1]).find(Boolean) ?? null
    })),
    body: lines.filter((line) => !STAMP.test(line)).join('\n')
  }
}

function withHashes(translation, hashes) {
  const { lines, sections } = docSections(translation)
  const after = new Map(sections.map(({ heading }, i) => [heading?.index ?? -1, hashes[i]]))
  const stamp = (index) => (after.has(index) ? [`<!-- sourceHash: ${after.get(index)} -->`] : [])
  return [
    ...stamp(-1),
    ...lines.flatMap((line, index) => (STAMP.test(line) ? [] : [line, ...stamp(index)]))
  ].join('\n')
}

function headingText(markdown) {
  return markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[`*_]/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

// The anchor ids Starlight gives a page's headings (h1 is the title, so not an anchor).
export function headingSlugs(markdown) {
  const slugger = new GithubSlugger()
  return docOutline(markdown)
    .headings.filter((heading) => heading.level > 1)
    .map((heading) => slugger.slug(headingText(heading.text)))
}

function headingLevels(markdown) {
  return docOutline(markdown)
    .headings.map((heading) => heading.level)
    .join(',')
}

export function translationStatus(repoPath, locale, repoDir = REPO_DIR) {
  const target = translationPath(repoPath, locale)
  const file = path.join(repoDir, target)
  if (!existsSync(file)) {
    return { repoPath, target, state: 'missing' }
  }
  const source = readFileSync(path.join(repoDir, repoPath), 'utf8')
  const translation = parseTranslation(readFileSync(file, 'utf8'))
  if (headingLevels(source) !== headingLevels(translation.body)) {
    return { repoPath, target, state: 'misshapen', reason: 'headings differ in count or level' }
  }
  const hashes = sectionHashes(source)
  const stale = translation.sections.findIndex((section, i) => section.recorded !== hashes[i])
  if (stale !== -1) {
    const heading = docOutline(source).headings[stale]
    const reason = `section ${heading ? `"${heading.text}"` : 1} changed`
    return { repoPath, target, state: 'stale', reason }
  }
  const want = docOutline(source).fences
  const got = docOutline(translation.body).fences
  const changed = want.findIndex((block, index) => block !== got[index])
  if (changed !== -1 || want.length !== got.length) {
    return { repoPath, target, state: 'misshapen', reason: `code block ${changed + 1} differs` }
  }
  return { repoPath, target, state: 'current' }
}

export function stampTranslation(target, repoDir = REPO_DIR) {
  const rel = path.relative(repoDir, path.resolve(target)).split(path.sep).join('/')
  const locale = LOCALES.find((code) => DOC_ROOTS.some((root) => rel.startsWith(`${root}${code}/`)))
  if (!locale) {
    throw new Error(
      `${rel} is not a translation (expected docs/user/<locale>/ or docs/reference/<locale>/)`
    )
  }
  const source = rel.replace(`/${locale}/`, '/')
  const english = readFileSync(path.join(repoDir, source), 'utf8')
  const file = path.join(repoDir, rel)
  const translation = readFileSync(file, 'utf8')
  // Stamps pair sections by position, so they only mean something once the headings match.
  if (headingLevels(english) !== headingLevels(translation)) {
    throw new Error(`${rel} must have the same headings as ${source} before it is stamped`)
  }
  const hashes = sectionHashes(english)
  const changed = parseTranslation(translation).sections.filter(
    (section, i) => section.recorded !== hashes[i]
  ).length
  writeFileSync(file, withHashes(translation, hashes))
  return { target: rel, source, changed, sections: hashes.length }
}

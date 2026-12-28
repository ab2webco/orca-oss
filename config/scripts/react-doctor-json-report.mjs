import { execFileSync } from 'node:child_process'
import path from 'node:path'

// The extensions react-doctor 0.9.1 lints (its SOURCE_FILE_PATTERN).
const REACT_DOCTOR_SOURCE_PATTERN = /\.(?:tsx?|jsx?|mts|mjs)$/
const OUT_OF_TIME_PATTERN = /exceeded|timed out|budget|max scan duration/i

function gitNames(root, args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 120_000
  })
    .split('\0')
    .filter(Boolean)
}

// What react-doctor is asked to check: changed and untracked source files, less the ones it skips.
export function changedSourceFiles(root, mergeBase, skipped) {
  const files = new Set([
    ...gitNames(root, ['diff', '--name-only', '-z', '--diff-filter=ACMRTUB', mergeBase]),
    ...gitNames(root, ['ls-files', '--others', '--exclude-standard', '-z'])
  ])
  return [...files]
    .filter((file) => REACT_DOCTOR_SOURCE_PATTERN.test(file) && !skipped.has(file))
    .sort()
}

function toPosix(file) {
  return file.split(path.sep).join('/')
}

function projectPrefix(root, project) {
  const relative = toPosix(path.relative(root, project.packageRoot ?? project.directory ?? root))
  return relative === '' ? '' : `${relative}/`
}

// Why the deepest root: mobile/ is its own project inside the root one.
function owningPrefix(file, prefixes) {
  return prefixes.filter((prefix) => file.startsWith(prefix)).sort((a, b) => b.length - a.length)[0]
}

/**
 * The projects react-doctor did not finish, each with the changed files it never confirmed
 * checking. Why not trust its exit code: it exits 0 after dropping a file whose oxlint batch timed
 * out, and its own reason names at most three files (ORCA-1826).
 */
export function incompleteProjects(root, report, candidates) {
  const projects = report.projects ?? []
  const prefixes = projects.map((project) => projectPrefix(root, project))
  return projects.flatMap((project, index) => {
    if (project.complete !== false) {
      return []
    }
    const prefix = prefixes[index]
    const analyzed = new Set((project.analyzedFiles ?? []).map((file) => `${prefix}${file}`))
    const reasons = Object.entries(project.skippedCheckReasons ?? {}).map(
      ([check, reason]) => `${check}: ${reason}`
    )
    return [
      {
        directory: prefix || './',
        analyzedCount: project.analyzedFileCount ?? analyzed.size,
        scannedCount: project.scannedFileCount,
        outOfTime: reasons.some((reason) => OUT_OF_TIME_PATTERN.test(reason)),
        reasons,
        unchecked: candidates.filter(
          (file) => owningPrefix(file, prefixes) === prefix && !analyzed.has(file)
        )
      }
    ]
  })
}

function annotationValue(value) {
  return String(value).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
}

export function printReportDiagnostics(root, report, log = console.log) {
  for (const project of report.projects ?? []) {
    const prefix = projectPrefix(root, project)
    for (const diagnostic of project.diagnostics ?? []) {
      const file = `${prefix}${diagnostic.normalizedFilePath ?? diagnostic.filePath}`
      const rule = `${diagnostic.plugin}/${diagnostic.rule}`
      if (diagnostic.severity === 'error') {
        log(
          `::error file=${annotationValue(file)},line=${diagnostic.line},title=${annotationValue(rule)}::${annotationValue(diagnostic.message)}`
        )
      }
      log(
        `${file}:${diagnostic.line}:${diagnostic.column} ${diagnostic.severity} ${rule}: ${diagnostic.message}`
      )
    }
    const seconds = ((project.elapsedMilliseconds ?? 0) / 1000).toFixed(1)
    log(
      `React Doctor checked ${project.analyzedFileCount ?? 0} of ${project.scannedFileCount ?? '?'} file(s) in ${projectPrefix(root, project) || './'} in ${seconds}s with ${(project.diagnostics ?? []).length} finding(s).`
    )
  }
}

export function printIncompleteProjects(projects, log = console.error) {
  for (const project of projects) {
    const verdict = project.outOfTime ? 'ran out of time and left' : 'left'
    log(
      `::error title=React Doctor did not finish::React Doctor ${verdict} ${project.scannedCount - project.analyzedCount} of ${project.scannedCount} file(s) unchecked in ${project.directory}.`
    )
    for (const reason of project.reasons) {
      log(`  ${reason}`)
    }
    log(`  Not checked (${project.unchecked.length}):`)
    for (const file of project.unchecked) {
      log(`    ${file}`)
    }
  }
}

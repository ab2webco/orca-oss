#!/usr/bin/env node

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Why the lockfile and not node_modules/electron: CI restores the Electron download cache before
// `pnpm install`, whose postinstall is what downloads Electron (ORCA-1579). No YAML parser is
// installed yet at that point, so this reads the root importer's block line by line.
export function resolveLockedElectronVersion(lockfileText) {
  const lines = lockfileText.split(/\r?\n/)
  const importersAt = lines.indexOf('importers:')
  if (importersAt === -1) {
    throw new Error('pnpm-lock.yaml has no importers section')
  }

  let inRootImporter = false
  for (let index = importersAt + 1; index < lines.length; index += 1) {
    const line = lines[index]
    if (/^\S/.test(line)) {
      break
    }
    if (/^ {2}\S/.test(line)) {
      inRootImporter = line === '  .:'
      continue
    }
    if (!inRootImporter || line !== '      electron:') {
      continue
    }
    for (let field = index + 1; field < lines.length && /^ {8}\S/.test(lines[field]); field += 1) {
      const match = /^ {8}version: '?([^'\s(]+)/.exec(lines[field])
      if (match) {
        return match[1]
      }
    }
  }
  throw new Error('pnpm-lock.yaml does not lock electron for the root importer')
}

if (import.meta.filename === resolve(process.argv[1] ?? '')) {
  const lockfilePath = resolve(import.meta.dirname, '../../pnpm-lock.yaml')
  console.log(resolveLockedElectronVersion(readFileSync(lockfilePath, 'utf8')))
}

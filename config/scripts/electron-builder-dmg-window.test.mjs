import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = join(import.meta.dirname, '..', '..')
const require = createRequire(import.meta.url)
const electronBuilderConfig = require('../electron-builder.config.cjs')
const { FileMatcher } = require('app-builder-lib/out/fileMatcher')

const { dmg } = electronBuilderConfig
// Finder's title bar sits inside the window frame that dmgbuild sizes to the picture, so it
// hides the bottom of the art: 32 pt on macOS 26 and later, 28 pt before.
const TITLE_BAR_PT = 32
// Finder draws the label under the icon; 12 pt text needs about this much below the icon.
const LABEL_BELOW_ICON_PT = 30

function pngSize(repoPath) {
  const bytes = readFileSync(join(REPO_ROOT, repoPath))
  expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG')
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

function retinaPath(repoPath) {
  return repoPath.replace(/\.png$/, '@2x.png')
}

describe('macOS install window (dmg)', () => {
  it('keeps the published DMG file names and gives the volume a clean name', () => {
    expect(dmg.artifactName).toBe('orca-macos-${arch}.${ext}')
    expect(dmg.title).toBe('${productName}')
    expect(electronBuilderConfig.productName).toBe('Orca')
    // The volume icon falls back to the app icon only while dmg.icon is left unset.
    expect(dmg.icon).toBeUndefined()
  })

  it('ships a Retina frame at exactly twice the size of the 1x background', () => {
    const normal = pngSize(dmg.background)
    const retina = pngSize(retinaPath(dmg.background))
    expect(retina).toEqual({ width: normal.width * 2, height: normal.height * 2 })
  })

  it('keeps the editable source the same size as the rendered background', () => {
    const svg = readFileSync(join(REPO_ROOT, 'resources', 'dmg-source', 'background.svg'), 'utf8')
    const viewBox = /viewBox="0 0 (\d+) (\d+)"/.exec(svg)
    expect(viewBox).not.toBeNull()
    expect({ width: Number(viewBox[1]), height: Number(viewBox[2]) }).toEqual(
      pngSize(dmg.background)
    )
  })

  it('places Orca and the Applications link inside the visible area, labels included', () => {
    const { width, height } = pngSize(dmg.background)
    const visibleHeight = height - TITLE_BAR_PT
    const half = dmg.iconSize / 2

    expect(dmg.contents).toHaveLength(2)
    expect(dmg.contents[0]).toMatchObject({ type: 'file' })
    expect(dmg.contents[0].path).toBeUndefined()
    expect(dmg.contents[1]).toMatchObject({ type: 'link', path: '/Applications' })
    for (const { x, y } of dmg.contents) {
      expect(x - half).toBeGreaterThan(0)
      expect(x + half).toBeLessThan(width)
      expect(y - half).toBeGreaterThan(0)
      expect(y + half + LABEL_BELOW_ICON_PT).toBeLessThan(visibleHeight)
    }
  })

  it('keeps the install window art out of app.asar', () => {
    const matcher = new FileMatcher('/app', '/dest', (value) => value, electronBuilderConfig.files)
    matcher.prependPattern('**/*')
    const isPacked = matcher.createFilter()
    const packs = (repoPath) => isPacked(join('/app', repoPath), { isDirectory: () => false })

    expect(packs('resources/dmg-source/background.svg')).toBe(false)
    expect(packs(dmg.background)).toBe(false)
    expect(packs(retinaPath(dmg.background))).toBe(false)
    // The app still reads the icons beside it.
    expect(packs('resources/build/icon.png')).toBe(true)
  })
})

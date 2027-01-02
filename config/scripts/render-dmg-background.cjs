// Renders resources/dmg-source/background.svg into the macOS install window's
// 1x and 2x backgrounds. Run it with `pnpm build:dmg-background`.
// Why Electron: it is already a dependency and draws the SVG with the repo's
// own Geist font, so the output does not depend on the fonts of the machine.
const { app, BrowserWindow } = require('electron')
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { execFileSync } = require('node:child_process')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')

const root = resolve(__dirname, '..', '..')
const sourcePath = join(root, 'resources', 'dmg-source', 'background.svg')
const fontPath = join(root, 'src', 'renderer', 'src', 'assets', 'fonts', 'Geist-Variable.woff2')
const SRGB_PROFILE = '/System/Library/ColorSync/Profiles/sRGB Profile.icc'
const outputs = [
  { scale: 1, path: join(root, 'resources', 'build', 'dmg-background.png') },
  { scale: 2, path: join(root, 'resources', 'build', 'dmg-background@2x.png') }
]

function readCanvasSize(svg) {
  const match = /viewBox="0 0 (\d+) (\d+)"/.exec(svg)
  if (!match) {
    throw new Error(`${sourcePath} needs a viewBox="0 0 <width> <height>"`)
  }
  return { width: Number(match[1]), height: Number(match[2]) }
}

function pageFor(svg) {
  const font = readFileSync(fontPath).toString('base64')
  return `<!doctype html><html><head><style>
@font-face { font-family: 'Geist'; src: url(data:font/woff2;base64,${font}) format('woff2'); font-weight: 100 900; }
html, body { margin: 0; padding: 0; overflow: hidden; background: transparent; }
body > svg { display: block; }
</style></head><body>${svg}</body></html>`
}

async function renderAll(svg, size) {
  const maxScale = Math.max(...outputs.map((output) => output.scale))
  // Why one window: a second offscreen window in the same run fails to load its page.
  const win = new BrowserWindow({
    show: false,
    width: size.width * maxScale,
    height: size.height * maxScale,
    useContentSize: true,
    transparent: true,
    webPreferences: { offscreen: true }
  })
  const dir = mkdtempSync(join(tmpdir(), 'orca-dmg-background-'))
  try {
    const page = join(dir, 'page.html')
    writeFileSync(page, pageFor(svg))
    await win.loadFile(page)
    await win.webContents.executeJavaScript('document.fonts.ready.then(() => document.fonts.size)')
    for (const { scale, path } of outputs) {
      const width = size.width * scale
      const height = size.height * scale
      await win.webContents.executeJavaScript(
        `Object.assign(document.querySelector('body > svg').style, { width: '${width}px', height: '${height}px' }); new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`
      )
      const image = await win.webContents.capturePage({ x: 0, y: 0, width, height })
      const exact =
        image.getSize().width === width ? image : image.resize({ width, height, quality: 'best' })
      writeFileSync(path, exact.toPNG())
      // Why: an untagged PNG leaves Finder to guess; the art is drawn in sRGB.
      execFileSync('sips', ['--embedProfile', SRGB_PROFILE, path], { stdio: 'ignore' })
      console.log(`wrote ${path} (${width}x${height})`)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
    win.destroy()
  }
}

app.disableHardwareAcceleration()
app.dock?.hide()
app
  .whenReady()
  .then(async () => {
    const svg = readFileSync(sourcePath, 'utf8')
    await renderAll(svg, readCanvasSize(svg))
    app.quit()
  })
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })

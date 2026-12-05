import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const script = resolve(import.meta.dirname, 'apt-mirror-fallback.sh')

// Shapes of the ubuntu24 runner image (mirror list) and the ubuntu base image (deb822 sources).
const RUNNER_MIRRORS = [
  'http://azure.archive.ubuntu.com/ubuntu/\tpriority:1',
  'https://archive.ubuntu.com/ubuntu/\tpriority:2',
  'https://security.ubuntu.com/ubuntu/\tpriority:3',
  ''
].join('\n')
const UBUNTU_SOURCES = [
  'Types: deb',
  'URIs: http://archive.ubuntu.com/ubuntu/',
  'Suites: noble noble-updates noble-backports',
  'Components: main universe restricted multiverse',
  '',
  'Types: deb',
  'URIs: http://security.ubuntu.com/ubuntu/',
  'Suites: noble-security',
  'Components: main universe restricted multiverse',
  ''
].join('\n')
const OTHER_SOURCES = [
  'deb https://packages.microsoft.com/ubuntu/24.04/prod noble main',
  'deb https://ppa.launchpadcontent.net/fish-shell/release-4/ubuntu noble main',
  ''
].join('\n')

function aptRoot() {
  const root = mkdtempSync(join(tmpdir(), 'orca-apt-mirror-'))
  mkdirSync(join(root, 'etc/apt/sources.list.d'), { recursive: true })
  writeFileSync(join(root, 'etc/apt/apt-mirrors.txt'), RUNNER_MIRRORS)
  writeFileSync(join(root, 'etc/apt/sources.list.d/ubuntu.sources'), UBUNTU_SOURCES)
  writeFileSync(join(root, 'etc/apt/sources.list.d/other.list'), OTHER_SOURCES)
  return root
}

function fallBack(root, env = {}) {
  return spawnSync('bash', [script, '--root', root], {
    encoding: 'utf8',
    env: { ...process.env, ...env }
  })
}

// apt-get stub: prints the index targets apt would list, or fails when asked to.
function fakeApt(targets, status = 0) {
  const bin = mkdtempSync(join(tmpdir(), 'orca-apt-bin-'))
  writeFileSync(
    join(bin, 'apt-get'),
    `#!/usr/bin/env bash\necho "$*" > "${bin}/args"\nprintf '%s' "$FAKE_TARGETS"\nexit ${status}\n`,
    { mode: 0o755 }
  )
  return { PATH: `${bin}:${process.env.PATH}`, FAKE_TARGETS: targets, argsFile: join(bin, 'args') }
}

function nobleRoot(sources) {
  const root = mkdtempSync(join(tmpdir(), 'orca-apt-mirror-'))
  mkdirSync(join(root, 'etc/apt/sources.list.d'), { recursive: true })
  writeFileSync(
    join(root, 'etc/os-release'),
    'NAME="Ubuntu"\nVERSION_CODENAME=noble\nUBUNTU_CODENAME=noble\n'
  )
  for (const [name, body] of Object.entries(sources)) {
    writeFileSync(join(root, 'etc/apt/sources.list.d', name), body)
  }
  return root
}

const ADDED = 'sources.list.d/orca-ubuntu-fallback.sources'
const MICROSOFT_ONLY = 'noble main Packages\nnoble main Translations\n'
const WITH_UBUNTU = `${MICROSOFT_ONLY}noble main Packages\nnoble universe Packages\nnoble-security universe Packages\n`

const read = (root, path) => readFileSync(join(root, 'etc/apt', path), 'utf8')

// Why (2026-11-11): runners could not resolve any *.ubuntu.com host, so every Canonical
// mirror in the list failed at once and only a mirror under another domain could answer.
describe('apt mirror fallback', () => {
  it('replaces every Canonical mirror in the runner mirror list with one fallback', () => {
    const root = aptRoot()
    const result = fallBack(root)
    expect(result.status).toBe(0)
    expect(read(root, 'apt-mirrors.txt')).toBe(
      'http://mirrors.edge.kernel.org/ubuntu/\tpriority:1\n'
    )
  })

  it('points the archive and security sources at the fallback', () => {
    const root = aptRoot()
    fallBack(root)
    expect(read(root, 'sources.list.d/ubuntu.sources')).toBe(
      UBUNTU_SOURCES.replaceAll(
        /http:\/\/(archive|security)\.ubuntu\.com\/ubuntu\//g,
        'http://mirrors.edge.kernel.org/ubuntu/'
      )
    )
  })

  it('leaves sources that are not a Canonical archive untouched', () => {
    const root = aptRoot()
    fallBack(root)
    expect(read(root, 'sources.list.d/other.list')).toBe(OTHER_SOURCES)
  })

  it('takes the fallback mirror from APT_FALLBACK_MIRROR', () => {
    const root = aptRoot()
    fallBack(root, { APT_FALLBACK_MIRROR: 'http://mirror.example.test/ubuntu/' })
    expect(read(root, 'apt-mirrors.txt')).toBe('http://mirror.example.test/ubuntu/\tpriority:1\n')
  })

  it('names the mirror it switched to', () => {
    const result = fallBack(aptRoot())
    expect(result.stderr).toContain('apt sources now use http://mirrors.edge.kernel.org/ubuntu/')
  })

  it('succeeds on a root without a mirror list', () => {
    const root = mkdtempSync(join(tmpdir(), 'orca-apt-mirror-'))
    mkdirSync(join(root, 'etc/apt'), { recursive: true })
    writeFileSync(
      join(root, 'etc/apt/sources.list'),
      'deb http://archive.ubuntu.com/ubuntu noble main\n'
    )
    expect(fallBack(root).status).toBe(0)
    expect(read(root, 'sources.list')).toBe(
      'deb http://mirrors.edge.kernel.org/ubuntu/ noble main\n'
    )
  })

  // Why (2026-11-19): runner image 20261116.133.1 listed only packages.microsoft.com, so the
  // rewrite found nothing to point at the fallback and every Ubuntu package stayed missing.
  it('adds an Ubuntu source on the fallback mirror when the image has none', () => {
    const root = nobleRoot({ 'microsoft-prod.list': OTHER_SOURCES })
    const result = fallBack(root, fakeApt(MICROSOFT_ONLY))
    expect(result.status).toBe(0)
    expect(read(root, ADDED)).toBe(
      [
        'Types: deb',
        'URIs: http://mirrors.edge.kernel.org/ubuntu/',
        'Suites: noble noble-updates noble-security',
        'Components: main universe',
        ''
      ].join('\n')
    )
    expect(result.stderr).toContain(
      'no Ubuntu apt source on this image; added /etc/apt/sources.list.d/orca-ubuntu-fallback.sources for noble on http://mirrors.edge.kernel.org/ubuntu/'
    )
  })

  it('asks apt for the index targets under the given root', () => {
    const root = nobleRoot({ 'microsoft-prod.list': OTHER_SOURCES })
    const apt = fakeApt(MICROSOFT_ONLY)
    fallBack(root, apt)
    expect(readFileSync(apt.argsFile, 'utf8')).toBe(
      `-o Dir=${root} indextargets --format $(RELEASE) $(COMPONENT) $(IDENTIFIER)\n`
    )
  })

  it('signs the added source with the Ubuntu archive keyring when the image has it', () => {
    const root = nobleRoot({ 'microsoft-prod.list': OTHER_SOURCES })
    mkdirSync(join(root, 'usr/share/keyrings'), { recursive: true })
    writeFileSync(join(root, 'usr/share/keyrings/ubuntu-archive-keyring.gpg'), '')
    fallBack(root, fakeApt(MICROSOFT_ONLY))
    expect(read(root, ADDED)).toContain(
      'Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg\n'
    )
  })

  it('only rewrites the sources of an image that has an Ubuntu archive', () => {
    const root = nobleRoot({ 'ubuntu.sources': UBUNTU_SOURCES })
    const result = fallBack(root, fakeApt(WITH_UBUNTU))
    expect(result.status).toBe(0)
    expect(existsSync(join(root, 'etc/apt', ADDED))).toBe(false)
    expect(read(root, 'sources.list.d/ubuntu.sources')).toContain(
      'URIs: http://mirrors.edge.kernel.org/ubuntu/'
    )
    expect(result.stderr).not.toContain('no Ubuntu apt source')
  })

  it('adds nothing when apt cannot list its index targets', () => {
    const root = nobleRoot({ 'microsoft-prod.list': OTHER_SOURCES })
    const result = fallBack(root, fakeApt('', 100))
    expect(result.status).toBe(0)
    expect(existsSync(join(root, 'etc/apt', ADDED))).toBe(false)
    expect(result.stderr).toContain('apt-get indextargets failed; not adding an Ubuntu apt source')
  })

  it('adds nothing on a system that is not Ubuntu', () => {
    const root = nobleRoot({ 'microsoft-prod.list': OTHER_SOURCES })
    writeFileSync(join(root, 'etc/os-release'), 'ID=debian\nVERSION_CODENAME=bookworm\n')
    expect(fallBack(root, fakeApt(MICROSOFT_ONLY)).status).toBe(0)
    expect(existsSync(join(root, 'etc/apt', ADDED))).toBe(false)
  })

  // Runs against the real apt on the Linux CI runners: the stubs above assume this output shape.
  it.skipIf(!existsSync('/usr/bin/apt-get'))(
    'reads the real apt target list under the root, with and without an Ubuntu source',
    () => {
      const bare = nobleRoot({ 'microsoft-prod.list': OTHER_SOURCES })
      expect(fallBack(bare).stderr).toContain('no Ubuntu apt source on this image')
      expect(existsSync(join(bare, 'etc/apt', ADDED))).toBe(true)

      // indextargets lists only fetched indexes, so the image's last update is laid down here.
      const ubuntu = nobleRoot({ 'ubuntu.sources': UBUNTU_SOURCES })
      const arch = spawnSync('dpkg', ['--print-architecture'], { encoding: 'utf8' }).stdout.trim()
      mkdirSync(join(ubuntu, 'var/lib/apt/lists'), { recursive: true })
      writeFileSync(
        join(
          ubuntu,
          `var/lib/apt/lists/archive.ubuntu.com_ubuntu_dists_noble_universe_binary-${arch}_Packages`
        ),
        ''
      )
      const result = fallBack(ubuntu)
      expect(result.stderr).not.toContain('no Ubuntu apt source')
      expect(existsSync(join(ubuntu, 'etc/apt', ADDED))).toBe(false)
    }
  )
})

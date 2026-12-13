import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ALL_RPC_METHODS } from './rpc/methods'
import {
  MOBILE_AGENT_TEAMS_NAMES_RUNTIME_CAPABILITY,
  MOBILE_AGENT_TEAMS_SETTINGS_RUNTIME_CAPABILITY,
  MOBILE_PLANE_BOARD_COLUMNS_RUNTIME_CAPABILITY,
  MOBILE_PLANE_BOARD_COMMENT_READS_RUNTIME_CAPABILITY,
  MOBILE_PLANE_BOARD_DATE_CLEARS_RUNTIME_CAPABILITY,
  MOBILE_PLANE_WORK_ITEM_DESCRIPTION_RUNTIME_CAPABILITY,
  MOBILE_PLANE_BOARD_MEMBERS_RUNTIME_CAPABILITY,
  MOBILE_PLANE_BOARD_WRITES_RUNTIME_CAPABILITY,
  MOBILE_PLUGIN_PANELS_RUNTIME_CAPABILITY,
  MOBILE_REMOTE_UPDATE_INSTALL_RUNTIME_CAPABILITY,
  MOBILE_TEAM_CONTROL_RUNTIME_CAPABILITY,
  MOBILE_TEAM_THREAD_RUNTIME_CAPABILITY,
  MOBILE_TEAM_LEVEL_RUNTIME_CAPABILITY,
  MOBILE_TEAM_SCENE_RUNTIME_CAPABILITY,
  RUNTIME_CAPABILITIES
} from '../../shared/protocol-version'

const MOBILE_DYNAMIC_RPC_METHODS = [
  // Why: computed sendRequest method names do not appear as literals in the
  // mobile source scan below, but still must stay mobile-authorized.
  'accounts.selectClaude',
  'accounts.selectCodex',
  'accounts.selectCodexForTarget',
  'terminal.createAgentSession',
  'terminal.ensureAgentSession',
  'github.updateIssue',
  'github.updatePRState',
  'gitlab.updateIssue',
  'gitlab.updateMR',
  // PR-sidebar reads/mutations: the mobile github-pr-rpc/mutations wrappers pass
  // the method name as a positional arg to sendGithubPrRead/sendMutation, so the
  // literal sendRequest('...') scan below cannot see them. List them here so the
  // allowlist + registration are still enforced.
  'github.repoSlug',
  'github.prForBranch',
  'github.workItemDetails',
  'github.prChecks',
  'github.prCheckDetails',
  'github.listAssignableUsers',
  'github.mergePR',
  'github.setPRAutoMerge',
  'github.requestPRReviewers',
  'github.removePRReviewers',
  'github.rerunPRChecks',
  'github.updatePRTitle',
  'github.addPRReviewCommentReply',
  'github.addIssueComment',
  'github.resolveReviewThread',
  'github.project.updateIssueCommentBySlug',
  'github.project.deleteIssueCommentBySlug',
  'hostedReview.forBranch'
]

const MOBILE_STREAMING_CLEANUP_RPC_METHODS = [
  // Why: shared-control unsubscribe methods are sent from generated cleanup
  // paths, so literal mobile source scanning cannot discover every one.
  'accounts.unsubscribe',
  'browser.screencast.unsubscribe',
  'notifications.unsubscribe',
  'runtime.clientEvents.unsubscribe',
  'session.tabs.unsubscribe',
  'session.tabs.unsubscribeAll',
  'terminal.unsubscribe'
]

function listSourceFiles(root: string): string[] {
  const entries = readdirSync(root)
  const files: string[] = []
  for (const entry of entries) {
    const path = join(root, entry)
    const stat = statSync(path)
    if (stat.isDirectory()) {
      files.push(...listSourceFiles(path))
      continue
    }
    if (!/\.[cm]?[jt]sx?$/.test(entry) || /\.test\.[cm]?[jt]sx?$/.test(entry)) {
      continue
    }
    files.push(path)
  }
  return files
}

function mobileLiteralRpcMethods(): string[] {
  const roots = [join(process.cwd(), 'mobile/app'), join(process.cwd(), 'mobile/src')]
  const methods = new Set<string>()
  for (const file of roots.flatMap(listSourceFiles)) {
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(/sendRequest\(\s*['"]([^'"]+)/g)) {
      methods.add(match[1]!)
    }
    for (const match of source.matchAll(/subscribe\(\s*['"]([^'"]+)/g)) {
      methods.add(match[1]!)
    }
    for (const match of source.matchAll(/method:\s*['"]([^'"]+)/g)) {
      const method = match[1]!
      if (method.includes('.')) {
        methods.add(method)
      }
    }
  }
  return [...methods].sort()
}

function mobileRpcMethods(): string[] {
  return [...new Set([...mobileLiteralRpcMethods(), ...MOBILE_DYNAMIC_RPC_METHODS])].sort()
}

function mobileRpcAllowlist(): Set<string> {
  const source = readFileSync(join(process.cwd(), 'src/main/runtime/runtime-rpc.ts'), 'utf8')
  const allowlist = source.match(/const MOBILE_RPC_METHOD_ALLOWLIST = new Set\(\[([\s\S]*?)\]\)/)
  if (!allowlist) {
    throw new Error('MOBILE_RPC_METHOD_ALLOWLIST not found')
  }
  return new Set([...allowlist[1]!.matchAll(/'([^']+)'/g)].map((match) => match[1]!))
}

function registeredRuntimeMethods(): Set<string> {
  return new Set(ALL_RPC_METHODS.map((method) => method.name))
}

describe('mobile RPC allowlist', () => {
  it('allows every RPC method used by the mobile app', () => {
    // Why: mobile-scoped runtime tokens are checked before dispatch. A mobile
    // feature can compile and still fail at runtime if its method is missing here.
    const allowed = mobileRpcAllowlist()
    const missing = mobileRpcMethods().filter((method) => !allowed.has(method))

    expect(missing).toEqual([])
  })

  // Why: pairing.createMobileQr mints a bearer credential for a NEW device. A paired phone
  // that could call it would be granting access the user never approved — while a runtime
  // client (web or remote desktop) calling it is exactly the pairing wizard for that host.
  it('registers the pairing-code minter as a runtime method the phone cannot call', () => {
    expect(registeredRuntimeMethods().has('pairing.createMobileQr')).toBe(true)
    expect(mobileRpcAllowlist().has('pairing.createMobileQr')).toBe(false)
  })

  it('registers every RPC method used by the mobile app', () => {
    // Why: the allowlist check runs before dispatch, but an allowlisted mobile
    // method still fails at runtime if it was never added to ALL_RPC_METHODS.
    const registered = registeredRuntimeMethods()
    const missing = mobileRpcMethods().filter((method) => !registered.has(method))

    expect(missing).toEqual([])
  })

  it('allows every cleanup RPC for mobile streaming subscriptions', () => {
    const allowed = mobileRpcAllowlist()
    const missing = MOBILE_STREAMING_CLEANUP_RPC_METHODS.filter((method) => !allowed.has(method))

    expect(missing).toEqual([])
  })

  it('allows exactly these Plane methods on the phone, and no others', () => {
    // Why an exact list and not a pair of membership checks: "these three are
    // allowed, those three are not" says nothing about a fourth. The next change
    // that opens plane.deleteWorkItem to a paired phone has to land here, in a
    // diff someone reads, rather than pass because nobody named it.
    const planeMethods = [...mobileRpcAllowlist()]
      .filter((method) => method.startsWith('plane.'))
      .sort()

    expect(planeMethods).toEqual([
      'plane.addWorkItemComment',
      'plane.createWorkItem',
      'plane.getWorkItem',
      'plane.listMembers',
      'plane.listProjects',
      'plane.listStates',
      'plane.listWorkItems',
      'plane.readWorkItemCommentThread',
      'plane.searchWorkItems',
      'plane.status',
      'plane.updateState',
      'plane.updateWorkItem'
    ])
  })

  it("allows exactly the Inbox, the Team panel's reads, the lead's reopen and the Team thread's posts on the phone", () => {
    // Why exact: member actions, the STOP switch and the lead's own board stay desktop decisions.
    const gameMethods = [...mobileRpcAllowlist()]
      .filter((method) => method.startsWith('game.'))
      .sort()

    expect(gameMethods).toEqual([
      'game.characters',
      'game.inboxThreads',
      'game.leadReopen',
      'game.leadStored',
      'game.leads',
      'game.ownerAnswer',
      'game.ownerPost',
      'game.ownerQuestionsAll',
      'game.ownerReplyToMember',
      'game.paneAdvisors',
      'game.sceneArt',
      'game.state'
    ])
  })

  it("opens the Team thread's answers and composer to the phone as one advertised capability", () => {
    // Why: an older host refuses these at dispatch, so the phone's Thread stays read-only without it.
    const allowed = mobileRpcAllowlist()
    expect(RUNTIME_CAPABILITIES).toContain(MOBILE_TEAM_THREAD_RUNTIME_CAPABILITY)
    expect(
      ['game.ownerReplyToMember', 'game.ownerPost'].filter((method) => !allowed.has(method))
    ).toEqual([])
  })

  it('opens the lead reads and reopen to the phone as one advertised capability', () => {
    // Why: an older host refuses these at dispatch, so the phone's + menu Team group keys on this.
    const allowed = mobileRpcAllowlist()
    expect(RUNTIME_CAPABILITIES).toContain(MOBILE_TEAM_CONTROL_RUNTIME_CAPABILITY)
    expect(
      ['game.leads', 'game.leadStored', 'game.leadReopen', 'game.paneAdvisors'].filter(
        (method) => !allowed.has(method)
      )
    ).toEqual([])
  })

  it('opens the scene art to the phone as its own advertised capability', () => {
    // Why: without it the phone draws the readable band instead of asking an older host for art.
    expect(RUNTIME_CAPABILITIES).toContain(MOBILE_TEAM_SCENE_RUNTIME_CAPABILITY)
    expect(mobileRpcAllowlist().has('game.sceneArt')).toBe(true)
  })

  it("opens the characters' XP to the phone as its own advertised capability", () => {
    // Why: the Team sheet's level bar reads game.characters; an older host refuses it, so the phone shows no bar.
    expect(RUNTIME_CAPABILITIES).toContain(MOBILE_TEAM_LEVEL_RUNTIME_CAPABILITY)
    expect(mobileRpcAllowlist().has('game.characters')).toBe(true)
  })

  it('advertises the Agent Teams settings fields as their own capability', () => {
    // Why: settings.update is strict, so an older host rejects the new keys; the phone sends them only under this.
    expect(RUNTIME_CAPABILITIES).toContain(MOBILE_AGENT_TEAMS_SETTINGS_RUNTIME_CAPABILITY)
  })

  it('advertises the Agent Teams names as their own capability (ORCA-1304)', () => {
    // Why apart from v1: a host with only the v1 settings rejects agentTeamsNames.
    expect(RUNTIME_CAPABILITIES).toContain(MOBILE_AGENT_TEAMS_NAMES_RUNTIME_CAPABILITY)
  })

  it('opens one Plane work item to the phone as its own advertised capability', () => {
    // Why its own capability: the phone asks plane.listWorkItems to omit
    // `description`, so the detail has to read it somewhere. A host that
    // allowlists neither, or only one of the two, would show a blank body —
    // so one flag stands for both and the phone keeps the list copy without it.
    const allowed = mobileRpcAllowlist()
    expect(RUNTIME_CAPABILITIES).toContain(MOBILE_PLANE_WORK_ITEM_DESCRIPTION_RUNTIME_CAPABILITY)
    expect(allowed.has('plane.getWorkItem')).toBe(true)
  })

  it('opens the Plane board write surface to the phone as one advertised capability', () => {
    // Why: the phone hides its write UI unless this is advertised, so the
    // capability and the methods it promises must land together.
    const allowed = mobileRpcAllowlist()
    expect(RUNTIME_CAPABILITIES).toContain(MOBILE_PLANE_BOARD_WRITES_RUNTIME_CAPABILITY)
    expect(
      ['plane.updateWorkItem', 'plane.createWorkItem', 'plane.addWorkItemComment'].filter(
        (method) => !allowed.has(method)
      )
    ).toEqual([])
  })

  it('opens Plane column edits to the phone as their own advertised capability', () => {
    // Why: writes.v1 hosts refuse the three state methods at dispatch, so the
    // phone's column menu keys on this capability alone.
    const allowed = mobileRpcAllowlist()
    expect(RUNTIME_CAPABILITIES).toContain(MOBILE_PLANE_BOARD_COLUMNS_RUNTIME_CAPABILITY)
    expect(
      ['plane.createState', 'plane.updateState', 'plane.deleteState'].filter((method) =>
        allowed.has(method)
      )
    ).toEqual(['plane.updateState'])
  })

  it('opens the Plane member list to the phone as its own advertised capability', () => {
    // Why: hosts that announce writes.v1 still refuse plane.listMembers, so the
    // assignee picker must key on this capability, not on writes.v1.
    const allowed = mobileRpcAllowlist()
    expect(RUNTIME_CAPABILITIES).toContain(MOBILE_PLANE_BOARD_MEMBERS_RUNTIME_CAPABILITY)
    expect(allowed.has('plane.listMembers')).toBe(true)
  })

  it('opens the Plane comment thread to the phone as its own advertised capability', () => {
    // Why: no published host through lab.55 allowlists a comment read, so a
    // writes.v1 host still refuses the thread; the reader keys on this alone.
    const allowed = mobileRpcAllowlist()
    expect(RUNTIME_CAPABILITIES).toContain(MOBILE_PLANE_BOARD_COMMENT_READS_RUNTIME_CAPABILITY)
    expect(allowed.has('plane.readWorkItemCommentThread')).toBe(true)
    // The PlaneComment[] reader stays off: its empty array hides a failed read.
    expect(allowed.has('plane.listWorkItemComments')).toBe(false)
  })

  it('advertises date clears as their own capability', () => {
    // Why: a writes.v1 host decodes a null date as undefined and answers ok without clearing it.
    expect(RUNTIME_CAPABILITIES).toContain(MOBILE_PLANE_BOARD_DATE_CLEARS_RUNTIME_CAPABILITY)
  })

  it('opens exactly the plugin panel surface to the phone, as one advertised capability', () => {
    // Why exact: consent, enablement and raw commands stay desktop decisions; a
    // phone only shows panels and relays their bridge calls through panelAction.
    const pluginMethods = [...mobileRpcAllowlist()]
      .filter((method) => method.startsWith('plugins.'))
      .sort()

    expect(RUNTIME_CAPABILITIES).toContain(MOBILE_PLUGIN_PANELS_RUNTIME_CAPABILITY)
    expect(pluginMethods).toEqual([
      'plugins.list',
      'plugins.panelAction',
      'plugins.readPanelEntry',
      'plugins.releasePanel'
    ])
  })

  it('lets a phone read update status and request only the offered install', () => {
    // Why: check, download and install stay desktop-only; the phone can only ask for the feed's own
    // offer, and the desktop countdown and opt-in gate that request (ORCA-612).
    const allowed = mobileRpcAllowlist()
    expect(
      ['updater.getStatus', 'updater.requestMobileInstall'].filter((method) => !allowed.has(method))
    ).toEqual([])
    expect(
      [
        'updater.check',
        'updater.download',
        'updater.install',
        'updater.cancelMobileInstall'
      ].filter((method) => allowed.has(method))
    ).toEqual([])
  })

  it('advertises the mobile install capability so older hosts keep the phone on status only', () => {
    expect(RUNTIME_CAPABILITIES).toContain(MOBILE_REMOTE_UPDATE_INSTALL_RUNTIME_CAPABILITY)
  })
})

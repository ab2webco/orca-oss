import type { TeamHost, TeamMachine } from './team-panel-model-types'

/** A machine's key, the same one the left Team view's host headings use. */
export function teamMachineKeyOf(host: TeamHost): string {
  return host.kind === 'local' ? 'local' : `remote:${host.environmentId ?? host.name}`
}

/** A host's system as people name it; null for an unknown or unreported one, never a guess. */
export function teamPlatformText(platform: string | null): string | null {
  const names: Record<string, string> = { darwin: 'macOS', linux: 'Linux', win32: 'Windows' }
  return platform !== null && Object.hasOwn(names, platform) ? names[platform] : null
}

/** One card on the Machines page: the machine, its system and the members running there. */
export type TeamMachinePageCard<M> = {
  key: string
  machine: TeamMachine
  platform: string | null
  members: M[]
}

/** This machine first, then each paired host in the team's order, each with the members on it. */
export function teamMachinePageCardsOf<M extends { host: TeamHost }>(args: {
  machines: readonly TeamMachine[]
  members: readonly M[]
  platformOf: (host: TeamHost) => string | null
}): TeamMachinePageCard<M>[] {
  const ordered = [
    ...args.machines.filter((one) => one.host.kind === 'local'),
    ...args.machines.filter((one) => one.host.kind !== 'local')
  ]
  return ordered.map((machine) => {
    const key = teamMachineKeyOf(machine.host)
    return {
      key,
      machine,
      platform: teamPlatformText(args.platformOf(machine.host)),
      members: args.members.filter((member) => teamMachineKeyOf(member.host) === key)
    }
  })
}

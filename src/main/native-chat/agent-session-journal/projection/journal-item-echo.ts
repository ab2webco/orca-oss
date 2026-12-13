// Ours at upstream's path (ORCA-1728): the echo field upstream's verbatim lifecycle mutation copies;
// the SQL reducer reads in the rest of upstream's file are not carried here.

/** Absent permits legacy inference; preserve unknown declarations without authorizing delivery recovery. */
export type JournalItemEcho = { echoOf?: unknown }

export function journalItemEchoFields(item: JournalItemEcho): JournalItemEcho {
  return Object.hasOwn(item, 'echoOf') ? { echoOf: item.echoOf ?? null } : {}
}

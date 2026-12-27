import { translate } from '@/i18n/i18n'

const MEMORY = /^memory pressure:/
const SLOT_HELD_BY = /^the setup slot, held by (.+)$/

/**
 * What a queued member waits on, short and in the app language. The host words it in English and a
 * paired host may run another build, so its known phrases are matched and anything else stays as
 * sent (ORCA-1783: "waiting on memory pressure: 3.1 GB free, …" read in English and was cut off).
 */
export function teamQueueReasonText(reason: string): string {
  const text = reason.trim()
  if (MEMORY.test(text)) {
    return translate('teamPanel.card.queueReason.memory', 'free memory')
  }
  const held = SLOT_HELD_BY.exec(text)
  if (held) {
    return translate('teamPanel.card.queueReason.setupOf', 'the setup slot, held by {{name}}', {
      name: held[1]
    })
  }
  switch (text) {
    case 'the setup before it':
      return translate('teamPanel.card.queueReason.setupBefore', 'the setup before it')
    case 'setup':
    case 'another setup':
      return translate('teamPanel.card.queueReason.anotherSetup', 'another setup')
    default:
      return text
  }
}

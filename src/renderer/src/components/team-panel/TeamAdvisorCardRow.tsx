import { translate } from '@/i18n/i18n'

/** Why here: core names its advisor only in the files core-vendor-adapters.txt lists. */
export const teamAdvisorSourceText = (): string => translate('teamPanel.advisor.source', 'Jev')

// ORCA-1718 stand-in: upstream's choice of what a Google sign-in asks for; its readiness fixes need setup our build lacks.
import type { GoogleAccountView } from '../../../../../shared/google/google-connect-types'
import {
  GOOGLE_CHOICE_SERVICES,
  GOOGLE_SERVICE_CHOICES,
  type GoogleServiceChoice
} from '../../../../../shared/google/google-scopes'

/** The choices this account signed in with, read from the services it checks. */
export function googleAccountChoices(account: GoogleAccountView): GoogleServiceChoice[] {
  const services = new Set(account.services.map((entry) => entry.service))
  return GOOGLE_SERVICE_CHOICES.filter((choice) =>
    GOOGLE_CHOICE_SERVICES[choice].some((service) => services.has(service))
  )
}

/** What a sign-in asks Google for: what the account has, else every service. */
export function googleSignInChoices(account: GoogleAccountView | undefined): GoogleServiceChoice[] {
  const choices = account ? googleAccountChoices(account) : []
  return choices.length > 0 ? choices : [...GOOGLE_SERVICE_CHOICES]
}

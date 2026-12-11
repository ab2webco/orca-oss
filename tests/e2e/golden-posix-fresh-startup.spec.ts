import { test } from './helpers/orca-app'
import { expectGuidedOnboarding } from './helpers/onboarding-guided'

test.skip(process.platform === 'win32', 'POSIX fresh-startup golden; Windows has its own suite')

test.describe('POSIX fresh startup golden', () => {
  test.use({ dismissOnboarding: false, seedTestRepo: false })

  test('fresh profile reaches onboarding normally @posix-profile-index-golden', async ({
    orcaPage
  }) => {
    await expectGuidedOnboarding(orcaPage, 30_000)
  })
})

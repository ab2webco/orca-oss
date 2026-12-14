import { test } from './helpers/orca-app'
import { expectGuidedOnboarding } from './helpers/onboarding-guided'

test.use({ dismissOnboarding: false, seedTestRepo: false })
test.skip(process.platform !== 'win32', 'Fresh-profile fsync regression is Windows-only')

test('fresh Windows profile reaches onboarding @windows-fresh-startup-golden', async ({
  orcaPage
}) => {
  await expectGuidedOnboarding(orcaPage, 30_000)
})

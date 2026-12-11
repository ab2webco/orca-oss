import type { Page } from '@stablyai/playwright-test'
import { expect } from './orca-app'

/** The guided first run's heading while any requirement is open (ORCA-1652). */
export const GUIDED_ONBOARDING_HEADING = /Get your team running/i

export async function expectGuidedOnboarding(page: Page, timeout = 15_000): Promise<void> {
  await expect(page.locator('[data-onboarding-guided]')).toBeVisible({ timeout })
}

/** Opens the original steps, which sit under Customize's extras, from the guided first run. */
export async function openOnboardingCustomize(page: Page): Promise<void> {
  await expectGuidedOnboarding(page)
  await page.locator('[data-onboarding-customize]').click()
  await expect(page.locator('[data-onboarding-extras]')).toBeVisible()
  await page.locator('[data-onboarding-extra-steps]').click()
  await expect(page.getByRole('heading', { name: /Pick your default agent/i })).toBeVisible()
}

/** From the first original step, back through Customize's extras to the guided first run. */
export async function backToGuidedOnboarding(page: Page): Promise<void> {
  await page
    .locator('[data-onboarding-modal] footer')
    .getByRole('button', { name: 'Back', exact: true })
    .click()
  await expect(page.locator('[data-onboarding-extras]')).toBeVisible()
  await page.locator('[data-onboarding-extras-back]').click()
  await expectGuidedOnboarding(page)
}

/** Picks a default agent in Customize, saves it with Continue and returns to the guided run. */
export async function chooseOnboardingAgent(page: Page, name: RegExp = /^Codex\s/): Promise<void> {
  await openOnboardingCustomize(page)
  const agent = page.getByRole('button', { name }).first()
  if (!(await agent.isVisible())) {
    await page.getByText(/Show \d+ more agents/).click()
  }
  await agent.click()
  const footer = page.locator('[data-onboarding-modal] footer')
  await footer.getByRole('button', { name: /^Continue\b/ }).click()
  await expect(page.getByRole('heading', { name: /Make it feel like home/i })).toBeVisible()
  await footer.getByRole('button', { name: 'Back', exact: true }).click()
  await backToGuidedOnboarding(page)
}

/** The project row's fix: Add a project opens over the guided run, which waits behind it. */
export async function addProjectFromOnboarding(page: Page): Promise<void> {
  await page.locator('[data-onboarding-check="project"] [data-onboarding-check-fix]').click()
  await expect(
    page.getByRole('dialog', { name: /Add (?:a server project|a project)/i })
  ).toBeVisible()
}

/** Leaves the guided run for later through its confirmation, as a person who starts on their own. */
export async function finishOnboardingLater(page: Page): Promise<void> {
  await expectGuidedOnboarding(page)
  await page.locator('[data-onboarding-later]').click()
  const confirm = page.getByRole('dialog', { name: /Skip onboarding\?/i })
  await confirm.getByRole('button', { name: 'Skip', exact: true }).click()
  await expect(page.locator('[data-onboarding-modal]')).toHaveCount(0)
}

import path from 'node:path'
import { test, expect } from './helpers/orca-app'
import { waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import type { Repo } from '../../src/shared/repo-types'

const MATCHING_PROJECT_COUNT = 240
const PICK_QUERY = 'Quick Commands'
const PICK_ROW = 'Appearance'
// Why: the narrow-width section toggle also names the current section, and only it carries aria-expanded.
const SECTION_ROW_SELECTOR = 'aside button:not([aria-expanded])'

function buildProjectPaths(): string[] {
  return Array.from({ length: MATCHING_PROJECT_COUNT }, (_, index) =>
    path.join(process.cwd(), '.e2e-settings-search', `project-${String(index).padStart(3, '0')}`)
  )
}

test.describe('Settings search responsiveness', () => {
  test('renders only the active settings pane when many projects match search', async ({
    orcaPage
  }) => {
    await waitForSessionReady(orcaPage)

    await orcaPage.evaluate(
      ({ projectPaths, projectCount }) => {
        const store = window.__store
        if (!store) {
          throw new Error('window.__store is not available')
        }
        const state = store.getState()
        const seedRepo = state.repos[0]
        if (!seedRepo) {
          throw new Error('Expected seeded repo for settings search regression')
        }
        const now = Date.now()
        const repos: Repo[] = Array.from({ length: projectCount }, (_, index) => ({
          ...seedRepo,
          id: `settings-search-repo-${index}`,
          path: projectPaths[index],
          displayName: `Project Long Search ${String(index).padStart(3, '0')}`,
          addedAt: now + index,
          upstream: null,
          hookSettings: undefined
        }))
        store.setState({ repos })
        state.openSettingsPage()
      },
      { projectPaths: buildProjectPaths(), projectCount: MATCHING_PROJECT_COUNT }
    )

    const searchInput = orcaPage.getByPlaceholder('Search settings')
    await expect(searchInput).toBeVisible()
    await searchInput.fill('Project Long Search')

    await expect
      .poll(() => orcaPage.evaluate(() => window.__store?.getState().settingsSearchQuery ?? ''), {
        timeout: 5_000,
        message: 'settings search query did not apply'
      })
      .toBe('Project Long Search')

    await expect(orcaPage.getByRole('button', { name: 'Project Long Search 000' })).toBeVisible()
    await expect
      .poll(() => orcaPage.locator('section.scroll-mt-8[data-settings-section]').count(), {
        timeout: 5_000,
        message: 'settings search rendered more than the active pane'
      })
      .toBe(1)

    const renderedSectionId = await orcaPage
      .locator('section.scroll-mt-8[data-settings-section]')
      .first()
      .getAttribute('data-settings-section')
    expect(renderedSectionId).toBe('repo-settings-search-repo-0')
  })

  test('keeps the picked section and drops the pending query (ORCA-1640)', async ({ orcaPage }) => {
    await waitForSessionReady(orcaPage)
    // Why: the spec finds rows by their English titles; the host may run another system locale.
    await writeSettings(orcaPage, { uiLanguage: 'en' })
    await orcaPage.evaluate(() => {
      const store = window.__store
      if (!store) {
        throw new Error('window.__store is not available')
      }
      store.getState().openSettingsPage()
    })

    const searchInput = orcaPage.getByPlaceholder('Search settings')
    const pickedRow = orcaPage.locator(SECTION_ROW_SELECTOR, { hasText: PICK_ROW })
    await expect(searchInput).toBeVisible()
    await expect(pickedRow).toBeVisible()

    // Precondition: once applied, the query hides the picked row, so the fallback would jump away from it.
    await searchInput.fill(PICK_QUERY)
    await expect
      .poll(() => orcaPage.evaluate(() => window.__store?.getState().settingsSearchQuery ?? ''))
      .toBe(PICK_QUERY)
    await expect(pickedRow).toHaveCount(0)
    await searchInput.fill('')
    await expect(pickedRow).toBeVisible()

    // Why: type and pick in one page task chain so the click lands inside the 150 ms debounce on any host.
    const pendingAtClick = await orcaPage.evaluate(
      async ({ query, rowTitle, rowSelector }) => {
        const store = window.__store
        if (!store) {
          throw new Error('window.__store is not available')
        }
        store.getState().setSettingsSearchQuery(query)
        // Why: yield one macrotask so React commits the typed query before the click reads it.
        await new Promise<void>((resolve) => {
          const channel = new MessageChannel()
          channel.port1.onmessage = () => resolve()
          channel.port2.postMessage(null)
        })
        const row = Array.from(document.querySelectorAll<HTMLButtonElement>(rowSelector)).find(
          (button) => button.textContent?.includes(rowTitle)
        )
        if (!row) {
          throw new Error(`settings row ${rowTitle} is not rendered`)
        }
        const pending = store.getState().settingsSearchQuery === ''
        row.click()
        return pending
      },
      { query: PICK_QUERY, rowTitle: PICK_ROW, rowSelector: SECTION_ROW_SELECTOR }
    )
    expect(pendingAtClick, 'the click must land before the debounced query applies').toBe(true)

    await expect
      .poll(() => orcaPage.evaluate(() => window.__store?.getState().settingsSearchInputQuery))
      .toBe('')
    await expect(searchInput).toHaveValue('')

    // Why: the bug fired when the debounce timer ran, so let that window pass before checking it did not.
    await orcaPage.evaluate(() => new Promise((resolve) => setTimeout(resolve, 400)))
    expect(await orcaPage.evaluate(() => window.__store?.getState().settingsSearchQuery)).toBe('')
    await expect(pickedRow).toHaveAttribute('aria-current', 'page')
  })
})

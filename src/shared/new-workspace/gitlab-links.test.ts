import { describe, expect, it } from 'vitest'
import { toGitLabIssueRoutePath } from './gitlab-links'

describe('toGitLabIssueRoutePath', () => {
  it('folds an incident route onto the issue route and leaves others alone', () => {
    expect(toGitLabIssueRoutePath('/group/app/-/issues/incident/42')).toBe('/group/app/-/issues/42')
    expect(toGitLabIssueRoutePath('/group/app/-/issues/42')).toBe('/group/app/-/issues/42')
    expect(toGitLabIssueRoutePath('/group/app/-/merge_requests/7')).toBe(
      '/group/app/-/merge_requests/7'
    )
  })
})

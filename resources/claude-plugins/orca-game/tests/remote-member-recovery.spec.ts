import { describe, expect, it } from 'vitest'

import { memberRemoteOf } from '../hooks/member-tags'

describe('a remote member a restart or a dropped link left behind', () => {
  it('keeps the asleep mark its host sent', () => {
    expect(memberRemoteOf({ host: 'imac', stateKnown: true, asleep: true })).toEqual({
      host: 'imac',
      stateKnown: true,
      asleep: true
    })
  })
})

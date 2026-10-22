import { describe, it, expect } from 'vitest'

/**
 * Sanity test so `npm test` has something to chew on. Real coverage starts
 * once the salvage targets (reconciliation, policy engine) land in Phase 3+.
 */
describe('Phase 0 sanity', () => {
  it('runs the test runner', () => {
    expect(1 + 1).toBe(2)
  })
})

import { describe, expect, it } from 'vitest'
import { isSignupAllowed, parseAllowlist } from '../../server/utils/signup-allowlist'

describe('signup allowlist', () => {
  it('is open when unset or empty', () => {
    expect(isSignupAllowed('anyone@x.com', parseAllowlist(undefined))).toBe(true)
    expect(isSignupAllowed('anyone@x.com', parseAllowlist(' , '))).toBe(true)
  })
  it('matches exact emails case-insensitively', () => {
    const list = parseAllowlist('Friend@Mail.com, other@x.ro')
    expect(isSignupAllowed('friend@mail.com', list)).toBe(true)
    expect(isSignupAllowed(' FRIEND@mail.com ', list)).toBe(true)
    expect(isSignupAllowed('stranger@mail.com', list)).toBe(false)
  })
  it('matches @domain entries on the whole domain only', () => {
    const list = parseAllowlist('@club.ro')
    expect(isSignupAllowed('a@club.ro', list)).toBe(true)
    expect(isSignupAllowed('a@myclub.ro', list)).toBe(false)
    expect(isSignupAllowed('a@club.ro.evil.com', list)).toBe(false)
  })
})

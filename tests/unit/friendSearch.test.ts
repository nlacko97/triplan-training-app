import { describe, expect, it } from 'vitest'
import { escapeLike, parseSearchQuery, MAX_QUERY } from '../../server/services/friends/search'

describe('friend search query', () => {
  it('needs at least 3 characters, so nobody can list every user', () => {
    expect(parseSearchQuery('')).toBeNull()
    expect(parseSearchQuery('  a ')).toBeNull()
    expect(parseSearchQuery('em')).toBeNull()
    expect(parseSearchQuery('emm')).toEqual({ kind: 'name', prefix: 'emm' })
  })

  it('collapses whitespace and caps length', () => {
    expect(parseSearchQuery('  laszlo   nagy ')).toEqual({ kind: 'name', prefix: 'laszlo nagy' })
    const long = parseSearchQuery('x'.repeat(200))
    expect(long?.kind === 'name' && long.prefix.length).toBe(MAX_QUERY)
  })

  it('treats anything with @ as an exact, lower-cased email', () => {
    expect(parseSearchQuery('Emma@Example.com')).toEqual({ kind: 'email', email: 'emma@example.com' })
  })

  it('rejects partial emails, so addresses cannot be guessed letter by letter', () => {
    expect(parseSearchQuery('emma@')).toBeNull()
    expect(parseSearchQuery('@gmail.com')).toBeNull()
    expect(parseSearchQuery('emma@gmail')).toBeNull()
  })

  it('escapes LIKE wildcards', () => {
    expect(escapeLike('a%b_c\\d')).toBe('a\\%b\\_c\\\\d')
    // "%%%" must not become a match-everything pattern.
    expect(parseSearchQuery('%%%')).toEqual({ kind: 'name', prefix: '%%%' })
    expect(escapeLike('%%%')).toBe('\\%\\%\\%')
  })
})

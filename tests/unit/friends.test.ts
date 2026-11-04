import { describe, expect, it } from 'vitest'
import { pairOf, shareFromOwner } from '../../server/services/friends/friendships'
import { ownerLevels, parseCursor } from '../../server/services/friends/feed'
import { inviteState, newInviteCode, normalizeEmail, signupPermitted } from '../../server/services/friends/invites'
import { parseAllowlist } from '../../server/utils/signup-allowlist'
import {
  ABSOLUTE_TARGET_WARNING,
  absoluteTargetWarnings,
  findAbsoluteTargets,
  projectActivity,
  sharedSessionCreateSchema,
  timeOfDayBucket,
} from '../../shared/friends'

/** A normalized activity payload with everything a friend must NOT see. */
const payload = {
  externalId: 'i193348048',
  source: 'intervals.icu',
  sport: 'run',
  title: 'Track 10×1k',
  description: 'Knee felt tight, private note',
  date: '2026-10-24',
  startTime: '2026-10-24T08:15:00',
  durationSec: 4300,
  movingTimeSec: 4200,
  distanceM: 14000,
  elevationGainM: 42,
  elevationSource: 'device',
  elevationGainIntervalsM: 130,
  avgHr: 161,
  maxHr: 188,
  hrLoad: 90,
  avgPower: 250,
  perceivedExertion: 8,
  sessionRpe: 340,
  trainingLoad: 97,
  intensity: 0.91,
  ctl: 85,
  atl: 90,
  tsb: -5,
  decoupling: 3.2,
  lthr: 171,
  trainingEffectAerobic: 4.1,
  estSweatLossMl: 900,
  groundContactMs: 230,
}

describe('pairOf', () => {
  it('sorts so a pair is always (low, high)', () => {
    expect(pairOf('b', 'a')).toEqual(['a', 'b'])
    expect(pairOf('a', 'b')).toEqual(['a', 'b'])
    expect(pairOf('x', 'x')).toEqual(['x', 'x'])
  })
})

describe('shareFromOwner', () => {
  const f = { userA: 'a', userB: 'b', aShares: 'sessions_load' as const, bShares: 'none' as const }
  it('reads the side of the OWNER, not the viewer', () => {
    expect(shareFromOwner(f, 'a')).toBe('sessions_load')
    expect(shareFromOwner(f, 'b')).toBe('none')
  })
})

describe('projectActivity: share levels', () => {
  it('none shows nothing at all', () => {
    expect(projectActivity(payload, 'none')).toBeNull()
  })

  it('sessions shows the allowed fields and hides load and IF', () => {
    const p = projectActivity(payload, 'sessions')!
    expect(p).toMatchObject({
      sport: 'run',
      title: 'Track 10×1k',
      date: '2026-10-24',
      timeOfDay: 'morning',
      movingTimeSec: 4200,
      distanceM: 14000,
      elevationGainM: 42,
    })
    expect(p.avgSpeedMps).toBeCloseTo(14000 / 4200, 5)
    expect(p.trainingLoad).toBeNull()
    expect(p.intensity).toBeNull()
  })

  it('sessions_load adds training load and IF, nothing else', () => {
    const p = projectActivity(payload, 'sessions_load')!
    expect(p.trainingLoad).toBe(97)
    expect(p.intensity).toBe(0.91)
    expect(Object.keys(p).sort()).toEqual(
      Object.keys(projectActivity(payload, 'sessions')!).sort(),
    )
  })

  it.each(['sessions', 'sessions_load'] as const)('%s never leaks health, effort or notes', (level) => {
    const json = JSON.stringify(projectActivity(payload, level))
    for (const secret of [
      'avgHr', 'maxHr', '161', '188', 'hrLoad', 'perceived', 'sessionRpe', 'Knee felt tight', 'description',
      'ctl', 'atl', 'tsb', 'decoupling', 'lthr', 'avgPower', 'sweat', 'groundContact', 'externalId', 'i193348048',
      'latitude', 'polyline', 'route',
    ]) {
      expect(json).not.toContain(secret)
    }
  })

  it("drops intervals' own elevation estimate (only the watch's ascent is shared)", () => {
    const p = projectActivity({ ...payload, elevationSource: 'intervals', elevationGainM: 130 }, 'sessions')!
    expect(p.elevationGainM).toBeNull()
  })

  it('survives a sparse payload', () => {
    const p = projectActivity({ sport: 'swim', date: '2026-10-01' }, 'sessions')!
    expect(p.title).toBe('Workout')
    expect(p.timeOfDay).toBeNull()
    expect(p.avgSpeedMps).toBeNull()
  })
})

describe('time of day', () => {
  it('buckets the athlete-local hour', () => {
    expect(timeOfDayBucket('2026-10-24T06:00:00')).toBe('morning')
    expect(timeOfDayBucket('2026-10-24T11:59:00')).toBe('morning')
    expect(timeOfDayBucket('2026-10-24T12:00:00')).toBe('afternoon')
    expect(timeOfDayBucket('2026-10-24T17:00:00')).toBe('evening')
    expect(timeOfDayBucket(null)).toBeNull()
    expect(timeOfDayBucket('garbage')).toBeNull()
  })
})

describe('ownerLevels (what the viewer may read in the feed)', () => {
  const rows = [
    // viewer v is user A of f1: friend b shares 'sessions' with v, v shares 'none' with b.
    { userA: 'v', userB: 'b', status: 'accepted' as const, aShares: 'none' as const, bShares: 'sessions' as const },
    // friend c (user A) shares 'sessions_load' with v (user B).
    { userA: 'c', userB: 'v', status: 'accepted' as const, aShares: 'sessions_load' as const, bShares: 'none' as const },
    // friend d shares nothing with v.
    { userA: 'd', userB: 'v', status: 'accepted' as const, aShares: 'none' as const, bShares: 'sessions_load' as const },
    // pending request: nothing visible.
    { userA: 'e', userB: 'v', status: 'pending' as const, aShares: 'sessions' as const, bShares: 'sessions' as const },
    // someone else's friendship.
    { userA: 'x', userB: 'y', status: 'accepted' as const, aShares: 'sessions_load' as const, bShares: 'sessions_load' as const },
  ]
  const levels = ownerLevels('v', rows)

  it('applies the level the OWNER grants the viewer', () => {
    expect(levels.get('b')).toBe('sessions')
    expect(levels.get('c')).toBe('sessions_load')
  })
  it('skips none, pending and unrelated pairs', () => {
    expect(levels.has('d')).toBe(false)
    expect(levels.has('e')).toBe(false)
    expect(levels.has('x')).toBe(false)
    expect(levels.has('y')).toBe(false)
  })
  it('includes the viewer at full detail', () => {
    expect(levels.get('v')).toBe('sessions_load')
  })
  it("the viewer's own setting never widens what a friend shows", () => {
    // v shares sessions_load with b (aShares) but b shares only sessions with v.
    const l = ownerLevels('v', [
      { userA: 'v', userB: 'b', status: 'accepted', aShares: 'sessions_load', bShares: 'sessions' },
    ])
    expect(l.get('b')).toBe('sessions')
  })
})

describe('feed cursor', () => {
  it('parses date|id', () => {
    expect(parseCursor('2026-10-24|123')).toEqual({ date: '2026-10-24', id: 123 })
  })
  it('rejects anything else', () => {
    expect(parseCursor("2026-10-24'; drop table")).toBeNull()
    expect(parseCursor(null)).toBeNull()
  })
})

describe('invites', () => {
  it('codes are url-safe and at least 12 chars, and not repeated', () => {
    const codes = new Set(Array.from({ length: 50 }, () => newInviteCode()))
    expect(codes.size).toBe(50)
    for (const c of codes) expect(c).toMatch(/^[A-Za-z0-9_-]{12,}$/)
  })

  const now = new Date('2026-11-04T12:00:00Z')
  const future = new Date('2026-11-10T12:00:00Z')
  const past = new Date('2026-11-01T12:00:00Z')

  it('a code without an email is multi-use until it expires', () => {
    expect(inviteState({ expiresAt: future, email: null, usedBy: null }, now)).toBe('ok')
    expect(inviteState({ expiresAt: future, email: null, usedBy: 'someone' }, now)).toBe('ok')
    expect(inviteState({ expiresAt: past, email: null, usedBy: null }, now)).toBe('expired')
  })
  it('a code with an email is single-use', () => {
    expect(inviteState({ expiresAt: future, email: 'a@b.c', usedBy: null }, now)).toBe('ok')
    expect(inviteState({ expiresAt: future, email: 'a@b.c', usedBy: 'u1' }, now)).toBe('used')
    expect(inviteState({ expiresAt: past, email: 'a@b.c', usedBy: null }, now)).toBe('expired')
  })
  it('expiry is exclusive of the exact instant', () => {
    expect(inviteState({ expiresAt: now, email: null, usedBy: null }, now)).toBe('expired')
  })
  it('lower-cases emails', () => {
    expect(normalizeEmail('  Friend@Mail.COM ')).toBe('friend@mail.com')
  })
})

describe('sign-up: allow-list OR invite', () => {
  const list = parseAllowlist('owner@x.com, @club.ro')
  it('allow-listed addresses pass without an invite', () => {
    expect(signupPermitted('owner@x.com', list, false)).toBe(true)
    expect(signupPermitted('a@club.ro', list, false)).toBe(true)
  })
  it('an invited address passes even when not on the list', () => {
    expect(signupPermitted('stranger@mail.com', list, true)).toBe(true)
  })
  it('neither: blocked', () => {
    expect(signupPermitted('stranger@mail.com', list, false)).toBe(false)
  })
  it('an open sign-up (no list) stays open', () => {
    expect(signupPermitted('anyone@x.com', [], false)).toBe(true)
  })
})

describe('absolute-target warning', () => {
  it('relative targets (% threshold pace, % FTP, zones, %LTHR) are fine', () => {
    expect(absoluteTargetWarnings('- 10m 75% Pace\n\n4x\n- 1000m 100% Pace\n- 2m 60% Pace', 'run')).toEqual([])
    expect(absoluteTargetWarnings('- 20m 90-95%', 'bike')).toEqual([])
    expect(absoluteTargetWarnings('- 20m Z2', 'bike')).toEqual([])
    expect(absoluteTargetWarnings('- 20m 80% LTHR', 'run')).toEqual([])
    expect(absoluteTargetWarnings('- 20m Z2 Pace', 'run')).toEqual([])
  })
  it('a fixed run pace warns (not an error)', () => {
    expect(findAbsoluteTargets('- 10m 4:30/km Pace', 'run')).toEqual(['pace'])
    expect(absoluteTargetWarnings('- 10m 4:30/km Pace', 'run')).toEqual([ABSOLUTE_TARGET_WARNING])
  })
  it('fixed watts warn, including inside repeats', () => {
    expect(findAbsoluteTargets('4x\n- 5m 250w\n- 2m 120w', 'bike')).toEqual(['power'])
  })
  it('no text, no warning', () => {
    expect(absoluteTargetWarnings(null, 'run')).toEqual([])
    expect(absoluteTargetWarnings('', 'bike')).toEqual([])
  })
})

describe('shared session input', () => {
  const base = { sport: 'run', title: 'Track', date: '2026-11-07', inviteeIds: ['u1'] }
  it('accepts a minimal meet-up', () => {
    const r = sharedSessionCreateSchema.safeParse({ ...base })
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.source).toEqual({ kind: 'none' })
  })
  it('needs at least one invitee, a real date and a sport that exists', () => {
    expect(sharedSessionCreateSchema.safeParse({ ...base, inviteeIds: [] }).success).toBe(false)
    expect(sharedSessionCreateSchema.safeParse({ ...base, date: '07/11/2026' }).success).toBe(false)
    expect(sharedSessionCreateSchema.safeParse({ ...base, sport: 'strength' }).success).toBe(false)
    expect(sharedSessionCreateSchema.safeParse({ ...base, startTime: '25:00' }).success).toBe(false)
  })
})

/**
 * Demo data for the landing pages: a week that reorganises itself when life
 * happens (per sport mode), plus session and recovery traces for the analysis
 * demos. Hand-authored so every move follows the real plan rules: hard days
 * never back to back, quality kept, volume trimmed when stress rises.
 */

export type DemoMode = 'run' | 'ride' | 'tri'
export type DemoSport = 'swim' | 'bike' | 'run' | 'strength'
export type DemoIntensity = 'easy' | 'mod' | 'hard'

export type DemoSession = { id: string; sport: DemoSport; title: string; min: number; intensity: DemoIntensity }
/** Day 0 = Monday; slot 0/1 stacks two sessions in a day. null = dropped this week. */
export type DemoPlacement = { d: number; s: number; title?: string; min?: number; intensity?: DemoIntensity } | null

export type DemoEvent = {
  key: 'planned' | 'travel' | 'lowhrv' | 'busy'
  label: string
  /** What the athlete told the coach (or what the watch said). */
  trigger: string
  /** Days marked as disrupted on the board. */
  blocked: number[]
}

export const DEMO_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export const DEMO_EVENTS: DemoEvent[] = [
  { key: 'planned', label: 'Sunday draft', trigger: 'Your week, drafted from your outline and last week’s training.', blocked: [] },
  { key: 'travel', label: 'Away Tue–Thu', trigger: '“Work trip Tuesday to Thursday. Hotel has a gym, no bike.”', blocked: [1, 2, 3] },
  { key: 'lowhrv', label: 'Low HRV', trigger: 'Tuesday 06:40 · HRV 14% under your 60-day baseline, resting HR +5.', blocked: [1] },
  { key: 'busy', label: 'Short on time', trigger: '“Thursday is chaos. 40 minutes, tops.”', blocked: [3] },
]

export const DEMO_MODES: { key: DemoMode; label: string }[] = [
  { key: 'run', label: 'Running' },
  { key: 'ride', label: 'Cycling' },
  { key: 'tri', label: 'Triathlon' },
]

type ModeData = {
  sessions: DemoSession[]
  weeks: Record<DemoEvent['key'], { place: Record<string, DemoPlacement>; changes: string[] }>
}

const P = (d: number, s = 0, extra: Omit<NonNullable<DemoPlacement>, 'd' | 's'> = {}): DemoPlacement => ({ d, s, ...extra })

export const DEMO_WEEKS: Record<DemoMode, ModeData> = {
  run: {
    sessions: [
      { id: 'r7', sport: 'run', title: 'Recovery jog', min: 30, intensity: 'easy' },
      { id: 'r1', sport: 'run', title: 'Intervals 6×800', min: 55, intensity: 'hard' },
      { id: 'r2', sport: 'run', title: 'Easy run', min: 45, intensity: 'easy' },
      { id: 'r3', sport: 'run', title: 'Tempo 3×10′', min: 60, intensity: 'hard' },
      { id: 'r4', sport: 'strength', title: 'Strength', min: 30, intensity: 'easy' },
      { id: 'r5', sport: 'run', title: 'Easy + strides', min: 50, intensity: 'easy' },
      { id: 'r6', sport: 'run', title: 'Long run', min: 105, intensity: 'mod' },
    ],
    weeks: {
      planned: { place: { r7: P(0), r1: P(1), r2: P(2), r3: P(3), r4: P(4), r5: P(5), r6: P(6) }, changes: [] },
      travel: {
        place: { r1: P(0), r7: P(2, 0, { title: 'Hotel treadmill', min: 30 }), r2: null, r3: P(4), r4: P(4, 1), r5: P(5), r6: P(6) },
        changes: ['Intervals move to Monday, before you fly.', 'Wednesday: 30 easy minutes on the hotel treadmill.', 'Tempo shifts to Friday, three days clear of Monday.', 'Travel counts as stress: −15% volume.'],
      },
      lowhrv: {
        place: { r7: P(0), r2: P(1, 0, { title: 'Easy 40′', min: 40 }), r1: P(3), r3: null, r4: P(4), r5: P(5), r6: P(6, 0, { min: 90 }) },
        changes: ['Today becomes an easy 40′. Intervals wait until Thursday.', 'Tempo is dropped: one quality run is enough while HRV recovers.', 'Long run trimmed to 90′.'],
      },
      busy: {
        place: { r7: P(0), r1: P(1), r2: P(2), r3: P(3, 0, { title: 'Tempo 2×10′', min: 40 }), r4: P(4), r5: P(5, 0, { min: 60 }), r6: P(6) },
        changes: ['Thursday’s tempo is compressed to 40′: same stimulus, shorter warm-up.', 'Saturday gets the missing 10 easy minutes.'],
      },
    },
  },
  ride: {
    sessions: [
      { id: 'b1', sport: 'strength', title: 'Strength', min: 40, intensity: 'easy' },
      { id: 'b2', sport: 'bike', title: 'VO2 5×4′', min: 75, intensity: 'hard' },
      { id: 'b3', sport: 'bike', title: 'Endurance', min: 90, intensity: 'easy' },
      { id: 'b4', sport: 'bike', title: 'Sweet spot 3×15′', min: 90, intensity: 'hard' },
      { id: 'b5', sport: 'bike', title: 'Recovery spin', min: 45, intensity: 'easy' },
      { id: 'b6', sport: 'bike', title: 'Long ride', min: 210, intensity: 'mod' },
      { id: 'b7', sport: 'bike', title: 'Endurance + sprints', min: 120, intensity: 'easy' },
    ],
    weeks: {
      planned: { place: { b1: P(0), b2: P(1), b3: P(2), b4: P(3), b5: P(4), b6: P(5), b7: P(6) }, changes: [] },
      travel: {
        place: { b1: P(0), b2: P(0, 1), b3: P(2, 0, { title: 'Hotel gym', min: 30 }), b4: P(4, 0, { title: 'Sweet spot 3×12′', min: 75 }), b5: null, b6: P(5), b7: P(6) },
        changes: ['VO2 work moves to Monday evening, before the trip.', 'Wednesday becomes 30′ of core in the hotel gym.', 'Sweet spot lands on Friday, trimmed to 3×12′.', 'The recovery spin is dropped; travel already rests the legs.'],
      },
      lowhrv: {
        place: { b1: P(0), b5: P(1), b3: P(2), b2: P(3), b4: P(4, 0, { title: 'Endurance 60′', min: 60, intensity: 'easy' }), b6: P(5), b7: P(6, 0, { min: 90 }) },
        changes: ['Today is a recovery spin. VO2 moves to Thursday.', 'Sweet spot becomes 60′ of endurance.', 'Sunday trimmed to 90′.'],
      },
      busy: {
        place: { b1: P(0), b2: P(1), b3: P(2), b4: P(3, 0, { title: 'Sweet spot 2×15′', min: 40 }), b5: P(4), b6: P(5), b7: P(6) },
        changes: ['Thursday keeps its quality: 2×15′ sweet spot fits in 40 minutes.'],
      },
    },
  },
  tri: {
    sessions: [
      { id: 't1', sport: 'swim', title: 'CSS 10×200', min: 60, intensity: 'mod' },
      { id: 't2', sport: 'strength', title: 'Gym', min: 40, intensity: 'easy' },
      { id: 't3', sport: 'run', title: 'Threshold 3×1k', min: 60, intensity: 'hard' },
      { id: 't4', sport: 'bike', title: 'Sweet spot', min: 75, intensity: 'mod' },
      { id: 't5', sport: 'swim', title: 'Aerobic 3k', min: 55, intensity: 'easy' },
      { id: 't6', sport: 'run', title: 'Long run', min: 100, intensity: 'mod' },
      { id: 't7', sport: 'bike', title: '3×12′ threshold', min: 90, intensity: 'hard' },
      { id: 't8', sport: 'run', title: 'Brick 20′', min: 20, intensity: 'mod' },
      { id: 't9', sport: 'bike', title: 'Long ride', min: 210, intensity: 'easy' },
    ],
    weeks: {
      planned: {
        place: { t1: P(0), t2: P(0, 1), t3: P(1), t4: P(2), t5: P(2, 1), t6: P(3), t7: P(5), t8: P(5, 1), t9: P(6) },
        changes: [],
      },
      travel: {
        place: { t1: P(0), t2: P(2, 0, { title: 'Hotel gym' }), t3: P(1), t4: P(4), t5: null, t6: P(3), t7: P(5), t8: P(5, 1), t9: P(6) },
        changes: ['Runs travel with you; the bike waits until Friday.', 'Wednesday becomes a hotel-gym session.', 'The aerobic swim is dropped; Monday’s CSS set covers the week.'],
      },
      lowhrv: {
        place: { t1: P(0), t2: P(0, 1), t5: P(1, 0, { title: 'Easy swim 2k', min: 40 }), t3: P(2), t4: P(3, 0, { title: 'Endurance 60′', min: 60, intensity: 'easy' }), t6: P(4), t7: P(5), t8: P(5, 1), t9: P(6) },
        changes: ['Today becomes an easy swim. Threshold run moves to Wednesday.', 'Thursday’s ride turns easy so the long run can follow on Friday.', 'Hard days stay apart: Wednesday and Saturday.'],
      },
      busy: {
        place: { t1: P(0), t2: P(0, 1), t3: P(1), t4: P(2), t5: P(2, 1), t6: P(3, 0, { title: 'Steady run 40′', min: 40 }), t7: P(5), t8: P(5, 1), t9: P(6, 0, { min: 240 }) },
        changes: ['The long run shrinks to a 40′ steady run.', 'The missing aerobic time moves into Sunday’s ride (+30′).'],
      },
    },
  },
}

export type PlacedSession = DemoSession & { d: number; s: number; changed: boolean; dropped: boolean }

/** Sessions of one mode as placed in one scenario (dropped ones flagged, kept at their planned spot). */
export function placeWeek(mode: DemoMode, event: DemoEvent['key']): PlacedSession[] {
  const data = DEMO_WEEKS[mode]
  const base = data.weeks.planned.place
  const week = data.weeks[event].place
  return data.sessions.map((s) => {
    const p = event in data.weeks && s.id in week ? week[s.id] : base[s.id]
    const b = base[s.id]!
    if (p === null || p === undefined) return { ...s, d: b.d, s: b.s, changed: true, dropped: true }
    const moved = p.d !== b.d || p.s !== b.s || !!p.title || !!p.min || !!p.intensity
    return { ...s, title: p.title ?? s.title, min: p.min ?? s.min, intensity: p.intensity ?? s.intensity, d: p.d, s: p.s, changed: moved, dropped: false }
  })
}

export function weekChanges(mode: DemoMode, event: DemoEvent['key']): string[] {
  return DEMO_WEEKS[mode].weeks[event].changes
}

export function weekMinutes(sessions: PlacedSession[]): number {
  return sessions.filter((s) => !s.dropped).reduce((a, s) => a + s.min, 0)
}

/* ─────────────── analysis demo data (deterministic) ─────────────── */

function rng(seed: number) {
  let x = seed >>> 0
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return ((x >>> 0) % 10000) / 10000
  }
}

/** 60 days of HRV (ms) with a 60-day baseline and the dip the low-HRV scenario reacts to. */
export function demoHrv(days = 60): { day: number; hrv: number }[] {
  const r = rng(7)
  return Array.from({ length: days }, (_, i) => {
    let v = 62 + Math.sin(i / 6) * 3 + (r() - 0.5) * 9
    if (i >= days - 3) v -= 9 + (i - (days - 3)) * 1.5
    return { day: i, hrv: Math.round(v * 10) / 10 }
  })
}

/**
 * A threshold session sampled every 10 s: warm-up, 3 work reps, recoveries,
 * cool-down. Heart rate lags and drifts; rep 3 shows a little decoupling.
 */
export function demoSession(): { t: number; power: number; hr: number; rep: number | null }[] {
  const r = rng(11)
  const out: { t: number; power: number; hr: number; rep: number | null }[] = []
  let hr = 110
  for (let t = 0; t <= 4200; t += 10) {
    let target = 150
    let rep: number | null = null
    const m = t / 60
    if (m >= 15 && m < 60) {
      const k = Math.floor((m - 15) / 15)
      const into = (m - 15) % 15
      if (into < 12) {
        target = 235
        rep = k + 1
      } else target = 130
    } else if (m >= 60) target = 125
    const power = Math.max(0, target + (r() - 0.5) * 22)
    const hrTarget = 95 + target * 0.3 + (rep ? rep * 1.6 : 0) + m * 0.04
    hr += (hrTarget - hr) * 0.06 + (r() - 0.5) * 0.8
    out.push({ t, power: Math.round(power), hr: Math.round(hr), rep })
  }
  return out
}

/** Sleep stages for one night in 5-minute steps (0 awake, 1 REM, 2 light, 3 deep). */
export function demoSleep(): number[] {
  const pattern = [0, 2, 2, 3, 3, 3, 2, 1, 2, 3, 3, 2, 2, 1, 1, 2, 2, 3, 2, 1, 1, 2, 2, 2, 1, 1, 1, 2, 0, 2, 1, 1, 2, 1, 0]
  return pattern.flatMap((s) => [s, s, s])
}

/** "x,y" polyline points for a series scaled into a w×h box. */
export function polyline(values: number[], w: number, h: number, min?: number, max?: number): string {
  const lo = min ?? Math.min(...values)
  const hi = max ?? Math.max(...values)
  const span = hi - lo || 1
  return values.map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(h - ((v - lo) / span) * h).toFixed(1)}`).join(' ')
}

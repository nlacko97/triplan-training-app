/**
 * Demo data and palettes for the app-faithful pieces of the landing pages
 * (`components/landing/app/*`). The pieces copy the real app's look (Today
 * card, week board, telemetry, zones, readiness) but run on this hand-made
 * data, so they never show a feature the app doesn't have.
 */
import { demoHrv, demoSession, type DemoMode, type DemoEvent } from '~/utils/landing-demo'

/* ───────────── palettes: the app's own light and dark tokens ───────────── */

type Palette = Record<`--ap-${string}`, string>

export const APP_DARK: Palette = {
  '--ap-bg': '#11100e',
  '--ap-card': '#1c1b18',
  '--ap-ink': '#f0ede5',
  '--ap-ink2': '#d4d0c6',
  '--ap-mute': '#a39f95',
  '--ap-line': '#34322d',
  '--ap-accent': '#ff5442',
  '--ap-pos': '#58b278',
  '--ap-warn': '#e89238',
  '--ap-swim': '#68a0c8',
  '--ap-bike': '#4ea66e',
  '--ap-run': '#ff5442',
  '--ap-strength': '#9c988e',
  '--ap-z1': '#e8e4da',
  '--ap-z2': '#5a9fdc',
  '--ap-z3': '#44ad6c',
  '--ap-z4': '#f0c434',
  '--ap-z5': '#f45448',
  '--ap-z6': '#ba2c48',
  '--ap-z7': '#9e60dc',
}

export const APP_LIGHT: Palette = {
  '--ap-bg': '#f6f4ee',
  '--ap-card': '#ffffff',
  '--ap-ink': '#0a0a0a',
  '--ap-ink2': '#2a2a2a',
  '--ap-mute': '#5a5750',
  '--ap-line': '#e5e1d6',
  '--ap-accent': '#ce281b',
  '--ap-pos': '#1f6a3d',
  '--ap-warn': '#a85400',
  '--ap-swim': '#2e5c7e',
  '--ap-bike': '#1a5c35',
  '--ap-run': '#ce281b',
  '--ap-strength': '#6a675f',
  '--ap-z1': '#c4c0b6',
  '--ap-z2': '#3f8fd0',
  '--ap-z3': '#2e9a58',
  '--ap-z4': '#ecb818',
  '--ap-z5': '#d42c24',
  '--ap-z6': '#921630',
  '--ap-z7': '#60268a',
}

/* ───────────── Today: the session and the readiness behind it ───────────── */

/** One structure step: minutes and zone (1–7), as the app's zone blocks draw it. */
export type Step = { min: number; z: number }

const reps = (n: number, work: Step, rest: Step): Step[] => Array.from({ length: n }, () => [work, rest]).flat()

export type TodaySession = {
  sport: 'swim' | 'bike' | 'run'
  title: string
  min: number
  key: boolean
  note: string
  steps: Step[]
}

const TODAY: Record<DemoMode, { rested: TodaySession; strained: TodaySession }> = {
  run: {
    rested: {
      sport: 'run', title: 'Intervals 6×800', min: 55, key: true,
      note: '800s at 3:52–3:58/km, 2′ jog between. Hold the pace, not the heart rate.',
      steps: [{ min: 15, z: 2 }, ...reps(6, { min: 3, z: 5 }, { min: 2, z: 1 }), { min: 10, z: 1 }],
    },
    strained: {
      sport: 'run', title: 'Easy 40′', min: 40, key: false,
      note: 'Conversational, HR under 140. The intervals move to Thursday.',
      steps: [{ min: 5, z: 1 }, { min: 30, z: 2 }, { min: 5, z: 1 }],
    },
  },
  ride: {
    rested: {
      sport: 'bike', title: 'VO2 5×4′', min: 75, key: true,
      note: '4′ at 268–280 W, 4′ easy spin between. Seated, high cadence.',
      steps: [{ min: 20, z: 2 }, ...reps(5, { min: 4, z: 5 }, { min: 4, z: 1 }), { min: 15, z: 1 }],
    },
    strained: {
      sport: 'bike', title: 'Recovery spin', min: 45, key: false,
      note: 'Under 150 W, cadence 90+. VO2 work moves to Thursday.',
      steps: [{ min: 5, z: 1 }, { min: 35, z: 1 }, { min: 5, z: 1 }],
    },
  },
  tri: {
    rested: {
      sport: 'run', title: 'Threshold 3×1k', min: 60, key: true,
      note: '1k reps at 4:30–4:35/km, 3′ jog. Even splits; the last rep is the test.',
      steps: [{ min: 15, z: 2 }, ...reps(3, { min: 5, z: 4 }, { min: 3, z: 1 }), { min: 11, z: 2 }, { min: 10, z: 1 }],
    },
    strained: {
      sport: 'swim', title: 'Easy swim 2k', min: 40, key: false,
      note: 'Long and smooth, no clock. The threshold run moves to Wednesday.',
      steps: [{ min: 8, z: 1 }, { min: 26, z: 2 }, { min: 6, z: 1 }],
    },
  },
}

export function todaySession(mode: DemoMode, strained: boolean): TodaySession {
  return TODAY[mode][strained ? 'strained' : 'rested']
}

export type Vital = { label: string; value: string; unit?: string; note: string; pos: number; band?: [number, number] }

export type Readiness = { score: number; label: string; directive: string; tone: 'pos' | 'warn'; vitals: Vital[] }

/** The app's "Ready for it?" panel for both states. Labels match `shared/readiness.ts`. */
export const READINESS: { rested: Readiness; strained: Readiness } = {
  rested: {
    score: 79, label: 'Good to go', tone: 'pos', directive: 'Go as planned',
    vitals: [
      { label: 'HRV', value: '64', unit: 'ms', note: 'Balanced', pos: 0.55, band: [0.3, 0.75] },
      { label: 'Sleep', value: '7h52', note: 'Score 84 · need 7h40', pos: 0.86 },
      { label: 'Body Battery', value: '88', note: 'Charged', pos: 0.88 },
      { label: 'Form', value: '+4', note: 'Neutral', pos: 0.55, band: [0.45, 0.65] },
    ],
  },
  strained: {
    score: 44, label: 'Fatigued', tone: 'warn', directive: 'Soften today',
    vitals: [
      { label: 'HRV', value: '52', unit: 'ms', note: '14% under baseline', pos: 0.16, band: [0.3, 0.75] },
      { label: 'Sleep', value: '5h41', note: 'Score 58 · need 7h40', pos: 0.58 },
      { label: 'Body Battery', value: '41', note: 'Drained', pos: 0.41 },
      { label: 'Form', value: '−18', note: 'Fatigued', pos: 0.2, band: [0.45, 0.65] },
    ],
  },
}

/* ───────────── session analysis: one threshold ride, measured ───────────── */

export const SESSION = demoSession()

/** Laps as the app's lap table shows them (work reps and the rest between). */
export const SESSION_LAPS = (() => {
  const laps: { name: string; from: number; to: number; watts: number; hr: number; rep: boolean }[] = []
  let cur: { name: string; from: number; rep: number | null } | null = null
  const flush = (to: number) => {
    if (!cur) return
    const rows = SESSION.filter((s) => s.t >= cur!.from && s.t < to)
    const avg = (k: 'power' | 'hr') => Math.round(rows.reduce((a, r) => a + r[k], 0) / Math.max(1, rows.length))
    laps.push({ name: cur.name, from: cur.from, to, watts: avg('power'), hr: avg('hr'), rep: cur.rep !== null })
  }
  for (const s of SESSION) {
    const name = s.rep ? `Rep ${s.rep}` : s.t < 900 ? 'Warm-up' : s.t >= 3600 ? 'Cool-down' : 'Easy'
    if (!cur || cur.name !== name) {
      flush(s.t)
      cur = { name, from: s.t, rep: s.rep }
    }
  }
  flush(SESSION[SESSION.length - 1]!.t + 10)
  return laps
})()

/** Time in power zone (minutes) for the same ride, as the app's zone card lists it. */
export const SESSION_ZONES = (() => {
  const ftp = 250
  const edges = [0.55, 0.75, 0.9, 1.05, 1.2, 1.5, Infinity]
  const names = ['Recovery', 'Endurance', 'Tempo', 'Threshold', 'VO₂max', 'Anaerobic', 'Neuromuscular']
  const sec = new Array(7).fill(0)
  for (const s of SESSION) sec[edges.findIndex((e) => s.power / ftp < e)] += 10
  const total = sec.reduce((a, b) => a + b, 0)
  return names.map((name, i) => ({ z: i + 1, name, min: Math.round(sec[i] / 60), pct: Math.round((sec[i] / total) * 100) }))
})()

/** Heart-rate drift per rep at the same power: the decoupling the app reports. */
export const SESSION_DECOUPLING = { pct: 3.1, reliable: true, verdict: 'Held together' }

/* ───────────── recovery: HRV against the 60-day baseline ───────────── */

export const HRV = demoHrv(60)
export const HRV_BASE = (() => {
  const v = HRV.map((d) => d.hrv)
  const mean = v.reduce((a, b) => a + b, 0) / v.length
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length)
  return { mean: Math.round(mean * 10) / 10, lo: Math.round((mean - 0.75 * sd) * 10) / 10, hi: Math.round((mean + 0.75 * sd) * 10) / 10 }
})()
/** 7-day rolling mean, as the app's HRV trend draws it. */
export const HRV_7D = HRV.map((_, i) => {
  const w = HRV.slice(Math.max(0, i - 6), i + 1)
  return Math.round((w.reduce((a, d) => a + d.hrv, 0) / w.length) * 10) / 10
})

/* ───────────── the coach conversation behind each replan ───────────── */

export type ChatLine = { who: 'me' | 'coach' | 'watch'; text: string }

const COACH: Record<DemoEvent['key'], ChatLine[]> = {
  planned: [
    { who: 'me', text: 'Can you draft next week? Same hours as this one.' },
    { who: 'coach', text: 'Drafted from your outline and last week’s load. Hard days are Tuesday and Saturday, with easy days between.' },
  ],
  travel: [
    { who: 'me', text: 'Work trip Tuesday to Thursday. Hotel has a gym, no bike.' },
    { who: 'coach', text: 'Moved the quality before you fly and kept the long day. Travel counts as stress, so volume is down a little.' },
  ],
  lowhrv: [
    { who: 'watch', text: 'HRV 52 ms · 14% under your 60-day baseline · resting HR +5' },
    { who: 'coach', text: 'Your recovery is lagging. Today goes easy; the hard session moves two days on, so the hard days still don’t touch.' },
  ],
  busy: [
    { who: 'me', text: 'Thursday is chaos. 40 minutes, tops.' },
    { who: 'coach', text: 'Kept Thursday’s quality and cut the warm-up. The missing easy time goes to the weekend.' },
  ],
}

export function coachLines(event: DemoEvent['key']): ChatLine[] {
  return COACH[event]
}

/** Weekly load bar per day (minutes), for the footer of each day column. */
export function dayMinutes(sessions: { d: number; min: number; dropped: boolean }[]): number[] {
  const out = new Array(7).fill(0)
  for (const s of sessions) if (!s.dropped) out[s.d] += s.min
  return out
}

export const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m}m`)
export const fmtClock = (sec: number) => `${Math.floor(sec / 3600)}:${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`

/** A plausible structure for any demo week session, from its intensity and length. */
export function stepsFor(s: { min: number; intensity: 'easy' | 'mod' | 'hard'; sport: string }): Step[] {
  if (s.sport === 'strength') return [{ min: s.min, z: 1 }]
  if (s.intensity === 'easy') return [{ min: Math.min(10, s.min * 0.15), z: 1 }, { min: s.min * 0.75, z: 2 }, { min: s.min * 0.1, z: 1 }]
  if (s.intensity === 'mod') return [{ min: s.min * 0.2, z: 2 }, { min: s.min * 0.6, z: 3 }, { min: s.min * 0.2, z: 1 }]
  const n = s.min >= 70 ? 4 : 3
  const work = (s.min * 0.5) / n
  return [{ min: s.min * 0.25, z: 2 }, ...reps(n, { min: work, z: 4 }, { min: work * 0.4, z: 1 }), { min: s.min * 0.05, z: 1 }]
}

/** Weekly hours for a 37-week season to an A-race: base, build, peak, taper, with deload weeks. */
export const SEASON = (() => {
  const out: { w: number; h: number; phase: 'base' | 'build' | 'peak' | 'taper'; deload: boolean }[] = []
  for (let w = 0; w < 37; w++) {
    const phase = w < 14 ? 'base' : w < 28 ? 'build' : w < 34 ? 'peak' : 'taper'
    const deload = phase !== 'taper' && w % 4 === 3
    let h = phase === 'base' ? 9 + w * 0.22 : phase === 'build' ? 11.5 + (w - 14) * 0.18 : phase === 'peak' ? 14.5 + (w - 28) * 0.2 : 12 - (w - 34) * 3
    if (deload) h *= 0.68
    out.push({ w, h: Math.round(h * 10) / 10, phase, deload })
  }
  return out
})()

/* ───────────── more app surfaces: notebook, records, calendar, fitness ───────────── */

export type Note = { cat: string; title: string; since: string; body: string }

/** The coach's notebook ("What my coach knows"), as demo notes. */
export const NOTES: Note[] = [
  { cat: 'Injuries & niggles', title: 'Left knee, after track sessions', since: '3 Oct', body: 'Sore on the outside after fast laps on the bend. Easy running is fine. Track work only if it’s quiet the day before.' },
  { cat: 'Test results', title: 'Swim threshold 1:53 /100m', since: '20 Oct', body: '25×100 held at 1:53.9 with 15″ rest. Aerobic sets now 2:01–2:08.' },
  { cat: 'Preferences', title: 'Long ride on Sunday, with the club', since: '14 Sep', body: 'Group pace is steady, not easy. Count it as moderate, keep Saturday light.' },
  { cat: 'Constraints', title: 'Ski week, 16–23 January', since: '29 Oct', body: 'No bike or pool. Use it as the deload of that block.' },
]

/** A note the coach writes during the demo, from what the athlete says. */
export const NEW_NOTE: Note & { said: string } = {
  said: 'Knee was fine on the track today. First time in a month.',
  cat: 'Injuries & niggles',
  title: 'Left knee: clear on track, 4 Nov',
  since: '4 Nov',
  body: 'First pain-free track session since October. Keep the quiet-day-before rule two more weeks.',
}

export type RecordCard = { label: string; value: string; sub?: string; where: string; date: string; sport: 'bike' | 'run' | 'swim'; spark: number[]; badge: 'All-time' | 'Season best' }

export const RECORDS: RecordCard[] = [
  { label: '20 min power', value: '249', sub: 'W', where: 'Threshold 3×12′', date: '1 Oct', sport: 'bike', spark: [221, 224, 222, 230, 228, 236, 241, 249], badge: 'All-time' },
  { label: '5 km', value: '21:09', sub: '4:14 /km', where: 'Track 5k time trial', date: '31 Oct', sport: 'run', spark: [23.4, 23.1, 22.9, 22.6, 22.7, 22.0, 21.6, 21.15], badge: 'All-time' },
  { label: '400 m', value: '7:09', sub: '1:47 /100m', where: 'Pool swim', date: '30 Oct', sport: 'swim', spark: [8.1, 7.9, 7.8, 7.7, 7.6, 7.45, 7.3, 7.15], badge: 'Season best' },
  { label: 'Highest fitness', value: '90.7', sub: 'CTL', where: 'Before the A-race', date: '15 Aug', sport: 'run', spark: [62, 66, 71, 74, 79, 83, 88, 90.7], badge: 'All-time' },
]

/** One month of training for the calendar: sports per day and weekly hours. Starts on a Monday. */
export const MONTH = (() => {
  const r = (() => {
    let x = 23
    return () => ((x = (x * 16807) % 2147483647) % 1000) / 1000
  })()
  const pattern: ('swim' | 'bike' | 'run' | 'strength')[][] = [['swim', 'strength'], ['run'], ['bike', 'swim'], ['run'], [], ['bike', 'run'], ['bike']]
  const days = Array.from({ length: 35 }, (_, i) => {
    const dow = i % 7
    const off = r() < 0.12
    const sports = off ? [] : pattern[dow]!
    return { i, date: i + 1, sports, min: sports.length ? Math.round(45 + r() * 70 + (dow >= 5 ? 90 : 0)) : 0 }
  })
  const weeks = Array.from({ length: 5 }, (_, w) => {
    const d = days.slice(w * 7, w * 7 + 7)
    return { w, hours: Math.round((d.reduce((a, x) => a + x.min, 0) / 60) * 10) / 10, sports: [...new Set(d.flatMap((x) => x.sports))] }
  })
  return { days, weeks }
})()

/** 26 weeks of fitness (CTL), fatigue (ATL) and form (TSB), smooth demo curves with deload dips. */
export const FITNESS = Array.from({ length: 182 }, (_, i) => {
  const wk = Math.floor(i / 7)
  const build = 52 + i * 0.19
  const deload = wk % 4 === 3 ? -4 * Math.sin(((i % 7) / 7) * Math.PI) : 0
  const ctl = Math.round((build + deload + Math.sin(i / 9) * 1.2) * 10) / 10
  const atl = Math.round((ctl + (wk % 4 === 3 ? -9 : 5) + Math.sin(((i % 7) / 7) * 2 * Math.PI - 1) * 5) * 10) / 10
  return { i, ctl, atl, tsb: Math.round((ctl - atl) * 10) / 10 }
})

/** Workout steps with the wording a watch shows. */
export function watchSteps(session: TodaySession): { name: string; target: string; sec: number; z: number }[] {
  const target: Record<string, Record<number, string>> = {
    run: { 1: '5:50–6:20 /km', 2: '5:15–5:40 /km', 4: '4:30–4:35 /km', 5: '3:52–3:58 /km' },
    bike: { 1: '< 150 W', 2: '170–190 W', 4: '235–245 W', 5: '268–280 W' },
    swim: { 1: 'easy', 2: '2:01–2:08 /100m', 4: '1:52–1:55 /100m', 5: '1:45 /100m' },
  }
  return session.steps.map((s, i) => ({
    name: i === 0 ? 'Warm up' : i === session.steps.length - 1 ? 'Cool down' : s.z >= 4 ? 'Work' : s.z <= 1 ? 'Recover' : 'Steady',
    target: target[session.sport]![s.z] ?? target[session.sport]![2]!,
    sec: Math.round(s.min * 60),
    z: s.z,
  }))
}

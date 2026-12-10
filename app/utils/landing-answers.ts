/**
 * Landing demo: the questions athletes ask of their data, the answers TriPlan
 * gives, and the chart geometry behind each answer. Pure and deterministic, so
 * the server and the client draw the same dots.
 */

export type AnswerKey = 'fitter' | 'recovered' | 'easy' | 'intervals'

export type Answer = {
  key: AnswerKey
  /** The question as the athlete would ask it. */
  q: string
  /** The answer in one or two plain sentences. */
  a: string
  /** A shorter version for a phone screen or a notification. */
  short: string
  /** One-word verdict. */
  verdict: string
  tone: 'pos' | 'warn'
  /** The Learn article behind the method. */
  why: { slug: string; title: string }
}

function noise(seed: number) {
  let s = seed
  return () => {
    s = (s * 9301 + 49297) % 233280
    return s / 233280 - 0.5
  }
}

const pace = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

/* the easy run's heart rate, minute by minute: zone 2, then drift */
const EASY_HR = (() => {
  const n = noise(5)
  return Array.from({ length: 51 }, (_, m) => {
    const base = m < 8 ? 125 + (16 * m) / 8 : m < 30 ? 142 + (2 * (m - 8)) / 22 : 144 + (11 * (m - 30)) / 20
    return base + n() * 1.6
  })
})()
const EASY_OVER = EASY_HR.findIndex((v, m) => m > 30 && v > 148)
export const EASY_MINUTES_OVER = 50 - EASY_OVER

export const ANSWERS: Answer[] = [
  {
    key: 'fitter',
    q: 'Am I getting fitter?',
    a: 'Yes. On steady runs at 140–150 bpm you are 24 s/km faster than in May.',
    short: '24 s/km faster than May at the same heart rate.',
    verdict: 'Yes',
    tone: 'pos',
    why: { slug: 'efficiency-factor', title: 'Efficiency: speed per heartbeat' },
  },
  {
    key: 'recovered',
    q: 'Am I recovered?',
    a: 'Not yet. Your HRV has sat under your own normal for three mornings, so Thursday’s intervals move to Saturday.',
    short: 'HRV under your normal for three mornings. Intervals move to Saturday.',
    verdict: 'Not yet',
    tone: 'warn',
    why: { slug: 'hrv', title: 'HRV: why the trend beats one morning' },
  },
  {
    key: 'easy',
    q: 'Was my easy run easy?',
    a: `Not quite. Pace held at 5:45 /km, but your heart rate drifted out of zone 2 for the last ${EASY_MINUTES_OVER} minutes. Start slower on warm days.`,
    short: `Heart rate left zone 2 for the last ${EASY_MINUTES_OVER} minutes. Start slower on warm days.`,
    verdict: 'Not quite',
    tone: 'warn',
    why: { slug: 'decoupling-durability', title: 'Decoupling and durability' },
  },
  {
    key: 'intervals',
    q: 'Did my intervals work?',
    a: 'Yes. All three reps landed inside 4:30–4:35 /km and the last was the fastest. Next week: 4×1k.',
    short: 'All three reps on target, the last one fastest. Next week: 4×1k.',
    verdict: 'Yes',
    tone: 'pos',
    why: { slug: 'threshold-pace', title: 'Threshold pace and critical speed' },
  },
]

export const answerOf = (k: AnswerKey) => ANSWERS.find((a) => a.key === k)!

/** Raw watch readings next to what they mean (the "numbers vs meaning" rows). */
export const MEANING = [
  { watch: 'HRV 52 ms', tag: 'Unbalanced', says: 'Three mornings under your own normal, since your biggest week of the block. Thursday’s intervals move to Saturday.' },
  { watch: '5:28 /km', tag: 'Avg HR 145', says: 'At this heart rate you ran 5:52 in May. That’s 24 seconds per kilometre of real fitness.' },
  { watch: 'Training effect 3.4', tag: 'Threshold', says: 'All three reps on target and the last one fastest. You’re ready for 4×1k next week.' },
] as const

/**
 * Chart geometry for one answer in a W × H box. `narrow` thins the ticks for
 * small boxes (a phone card or a phone screen).
 */
export function answerChart(narrow: boolean) {
  const W = narrow ? 340 : 600
  const H = narrow ? 250 : 240
  const L = narrow ? 46 : 52
  const R = W - 14
  const T = 22
  const B = H - 40
  const px = (f: number) => L + f * (R - L)
  const py = (v: number, lo: number, hi: number) => B - ((v - lo) / (hi - lo)) * (B - T)
  const months = narrow ? ['May', 'Jul', 'Sep'] : ['May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct']

  /* am I getting fitter? steady runs at 140–150 bpm, May → October (faster is up) */
  const fit = (() => {
    const n = noise(7)
    const y = (s: number) => py(-s, -366, -318)
    return {
      runs: Array.from({ length: 52 }, (_, i) => {
        const f = i / 51
        return { x: px(f), y: y(352 - 24 * f + n() * 16) }
      }),
      from: { x: px(0), y: y(352) },
      to: { x: px(1), y: y(328) },
      yTicks: [360, 340, 320].map((s) => ({ y: y(s), label: pace(s) })),
      xTicks: months.map((m, i) => ({ x: px(narrow ? (i * 2) / 5 : i / 5), label: m })),
    }
  })()

  /* am I recovered? 30 mornings of HRV against the athlete's own normal */
  const hrv = (() => {
    const n = noise(11)
    const lo = 46
    const hi = 72
    const vals = Array.from({ length: 30 }, (_, i) => (i >= 27 ? [51, 53, 52][i - 27]! : 62 + n() * 9))
    const avg = vals.map((_, i) => {
      const w = vals.slice(Math.max(0, i - 6), i + 1)
      return w.reduce((a, b) => a + b, 0) / w.length
    })
    const x = (i: number) => px(i / 29)
    return {
      band: { y1: py(67, lo, hi), y2: py(57, lo, hi) },
      dots: vals.map((v, i) => ({ x: x(i), y: py(v, lo, hi), low: v < 57 })),
      line: avg.map((v, i) => `${x(i).toFixed(1)},${py(v, lo, hi).toFixed(1)}`).join(' '),
      yTicks: [70, 60, 50].map((v) => ({ y: py(v, lo, hi), label: `${v}` })),
      xTicks: [
        { x: px(0), label: '30 days ago', anchor: 'start' },
        { x: px(1), label: 'Today', anchor: 'end' },
      ],
    }
  })()

  /* was my easy run easy? heart rate over 50 minutes, zone 2 shaded */
  const easy = (() => {
    const lo = 120
    const hi = 160
    const x = (m: number) => px(m / 50)
    return {
      zone: { y1: py(148, lo, hi), y2: py(130, lo, hi) },
      zoneLabel: { x: px(0.42), y: py(130, lo, hi) - 8 },
      line: EASY_HR.map((v, m) => `${x(m).toFixed(1)},${py(v, lo, hi).toFixed(1)}`).join(' '),
      drift: { x1: x(EASY_OVER), x2: x(50) },
      yTicks: [160, 148, 130].map((v) => ({ y: py(v, lo, hi), label: `${v}` })),
      xTicks: (narrow ? [0, 25, 50] : [0, 10, 20, 30, 40, 50]).map((m) => ({ x: x(m), label: `${m}′` })),
    }
  })()

  /* did the intervals work? three 1 km reps against a 4:30–4:35 target (faster is up) */
  const reps = (() => {
    const y = (s: number) => py(-s, -283, -263)
    const colW = (R - L) / 3
    return {
      band: { y1: y(270), y2: y(275) },
      label: { x: L + colW, y: y(275) + 20 },
      reps: [273, 272, 270].map((s, i) => ({ cx: L + colW * (i + 0.5), y: y(s), label: pace(s), name: `Rep ${i + 1}` })),
      yTicks: [265, 270, 275, 280].map((s) => ({ y: y(s), label: pace(s) })),
    }
  })()

  return { W, H, L, R, T, B, fit, hrv, easy, reps }
}

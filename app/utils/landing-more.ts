/**
 * Demo data for the round-5 landing components (friends, shared sessions,
 * workout builder, run form, Sunday re-plan, coach proposals, race countdown,
 * Season Wrapped). Hand-made, but every piece mirrors a feature the app ships:
 * the friend feed only carries the fields `projectActivity` allows, the
 * builder text parses with `shared/workout/parse.ts`, and shared-session
 * targets resolve per athlete the way relative intervals targets do.
 */

/* ───────────── friends timeline (allow-listed fields only) ───────────── */

export type FriendPost = {
  id: string
  who: string
  initials: string
  hue: number
  sport: 'swim' | 'bike' | 'run'
  title: string
  when: string
  stats: [string, string][]
  /** Reactions by kind (Nod, Fire, Quick, Grit, Flow), as the timeline shows them. */
  reactions: Partial<Record<'nod' | 'fire' | 'quick' | 'grit' | 'flow', number>>
  /** A timeline highlight, from `shared/friendsHighlights.ts` kinds. */
  highlight?: string
}

export const FRIEND_FEED: FriendPost[] = [
  { id: 'f1', who: 'Maya', initials: 'MA', hue: 280, sport: 'run', title: 'Long run, river loop', when: 'Sun · morning', stats: [['Distance', '18.2 km'], ['Time', '1:42:10'], ['Pace', '5:36 /km']], reactions: { nod: 3, flow: 1 }, highlight: 'Longest run since August' },
  { id: 'f2', who: 'Andrei', initials: 'AN', hue: 160, sport: 'bike', title: 'Sweet spot 3×15′', when: 'Sat · afternoon', stats: [['Distance', '64 km'], ['Time', '2:05'], ['Elevation', '480 m']], reactions: { fire: 2 } },
  { id: 'f3', who: 'Ioana', initials: 'IO', hue: 200, sport: 'swim', title: 'Masters, CSS set', when: 'Sat · morning', stats: [['Distance', '3.2 km'], ['Time', '1:04'], ['Pace', '1:58 /100m']], reactions: { quick: 4, nod: 2 }, highlight: 'Day 5 in a row' },
]

/* ───────────── shared session: one workout, two athletes ───────────── */

/** Relative pace targets (95–100% of threshold pace) resolved for each athlete. */
export const SHARED_SESSION = {
  title: 'Track 5×1k',
  when: 'Thursday 18:30 · Track, lane 3',
  text: '- 15m Z2 Pace\n\n5x\n- 1km 95-100% Pace\n- 2m Z1 Pace\n\n- 10m Z1 Pace',
  athletes: [
    { who: 'You', initials: 'YO', hue: 8, threshold: '4:30 /km', target: '4:30–4:44 /km', status: 'Organiser' },
    { who: 'Maya', initials: 'MA', hue: 280, threshold: '4:50 /km', target: '4:50–5:05 /km', status: 'Accepted' },
  ],
}

/* ───────────── workout builder ───────────── */

/** What the builder types, line by line (real intervals.icu syntax). */
export const BUILDER_TEXT = ['Warmup', '- 15m Z2 Pace', '', 'Main set 3x', '- 1km 95-100% Pace', '- 3m Z1 Pace', '', 'Cooldown', '- 10m Z1 Pace']

/** The blocks each finished line produces (minutes at this athlete's paces, zone 1–7). */
export const BUILDER_BLOCKS: { line: number; min: number; z: number; label: string }[] = [
  { line: 1, min: 15, z: 2, label: 'Warm-up · 5:15–5:40 /km' },
  { line: 4, min: 4.6, z: 4, label: 'Rep 1 · 1 km at 4:30–4:44' },
  { line: 5, min: 3, z: 1, label: 'Jog 3′' },
  { line: 4, min: 4.6, z: 4, label: 'Rep 2 · 1 km at 4:30–4:44' },
  { line: 5, min: 3, z: 1, label: 'Jog 3′' },
  { line: 4, min: 4.6, z: 4, label: 'Rep 3 · 1 km at 4:30–4:44' },
  { line: 5, min: 3, z: 1, label: 'Jog 3′' },
  { line: 8, min: 10, z: 1, label: 'Cool-down' },
]

/* ───────────── technique: run form judged at your usual pace ───────────── */

export type FormMetric = { label: string; value: string; unit: string; status: 'good' | 'watch' | 'ok'; note: string; trend: number[] }

export const RUN_FORM: FormMetric[] = [
  { label: 'Cadence', value: '172', unit: 'spm', status: 'ok', note: 'In your usual range. +5% is the cheapest way to cut bounce.', trend: [168, 169, 170, 169, 171, 172, 172] },
  { label: 'Vertical oscillation', value: '9.8', unit: 'cm', status: 'watch', note: '1.2 cm more bounce than runners at your pace. Try quicker, shorter steps.', trend: [9.1, 9.3, 9.4, 9.6, 9.5, 9.7, 9.8] },
  { label: 'Ground contact', value: '248', unit: 'ms', status: 'ok', note: 'A fatigue marker, not a goal. It rises late in long runs.', trend: [252, 250, 251, 249, 248, 249, 248] },
  { label: 'L/R balance', value: '49.6', unit: '% L', status: 'good', note: 'Even. Worth watching while the left knee settles.', trend: [49.1, 49.3, 49.4, 49.5, 49.6, 49.6, 49.6] },
]

/* ───────────── Sunday re-plan ───────────── */

export const SUNDAY = {
  review: { done: 11, planned: 12, hours: '13.1', plannedHours: '13.6', load: 612, missed: 'Friday swim (late meeting)' },
  why: [
    'HRV sat under your baseline Thursday and Friday, so Monday stays easy.',
    'Your knee note: track work only after a quiet day. Wednesday is clear.',
    'Week 2 of Block B: long ride +15′, run volume flat.',
  ],
  next: { sessions: 10, hours: '13.9', load: 640 },
}

/* ───────────── coach proposal card ───────────── */

export const PROPOSAL = {
  ask: 'Can I swap Tuesday and Wednesday? Dentist on Tuesday evening.',
  title: 'Move Threshold 3×1k to Wednesday',
  changes: [
    { from: 'Tue', to: 'Wed', what: 'Threshold 3×1k · 60′', sport: 'run' as const },
    { from: 'Wed', to: 'Tue', what: 'Easy swim 2k · 40′', sport: 'swim' as const },
  ],
  checks: ['No hard days back to back', 'Week load 612 of 680 cap', 'Long ride keeps its day before rest'],
}

/* ───────────── race countdown ───────────── */

export const RACE = {
  name: 'Danube 70.3',
  date: '30 May',
  days: 206,
  phase: 'Base',
  week: 9,
  weeks: 37,
  ctl: { now: 84, target: 95 },
  legs: [
    { sport: 'swim' as const, dist: '1.9 km', goal: '36:00' },
    { sport: 'bike' as const, dist: '90 km', goal: '2:48' },
    { sport: 'run' as const, dist: '21.1 km', goal: '1:44' },
  ],
}

/* ───────────── Season Wrapped story ───────────── */

export type WrappedSlide = { k: string; big: string; unit?: string; line: string; tone: 'run' | 'bike' | 'swim' | 'accent' | 'pos' }

export const WRAPPED: WrappedSlide[] = [
  { k: 'Your 2026', big: '412', unit: 'hours', line: 'Of moving. 61 of them in the pool.', tone: 'accent' },
  { k: 'Longest week', big: '17.8', unit: 'h', line: 'Week of 10 August. Three weeks before the race.', tone: 'bike' },
  { k: 'Records', big: '9', unit: 'PRs', line: '5 km in 21:09. Your best 20 minutes: 249 W.', tone: 'run' },
  { k: 'Consistency', big: '48', unit: 'of 52 weeks', line: 'Trained in all but four. Two were ski trips.', tone: 'pos' },
  { k: 'Pool', big: '1:47', unit: '/100m', line: 'Your best 400. Down 14 s since spring.', tone: 'swim' },
]

/* ───────────── durability: late-run fade ───────────── */

export const DURABILITY = [
  { hour: '0–1 h', pace: '5:31', hr: 141, drift: 0 },
  { hour: '1–2 h', pace: '5:34', hr: 146, drift: 2.4 },
  { hour: '2 h +', pace: '5:44', hr: 151, drift: 6.1 },
]

/* ───────────── race plan: course, targets, splits, fuel ───────────── */

/** 90 km bike course elevation (m), one point per km: rolling with two climbs. */
export const COURSE = Array.from({ length: 91 }, (_, km) => {
  const climb = (c: number, w: number, h: number) => h * Math.exp(-((km - c) ** 2) / (2 * w * w))
  return Math.round(180 + 12 * Math.sin(km / 4) + climb(28, 5, 210) + climb(64, 4, 160))
})

/** Predicted race at a given average bike power (simple, monotone demo model). */
export function racePrediction(watts: number) {
  const bikeMin = 168 * (185 / watts) ** (1 / 3)
  const fade = Math.max(0, (watts - 190) * 0.55)
  const runMin = 104 + fade
  const total = 36 + 3.2 + bikeMin + 2 + runMin
  const fmt = (m: number) => `${Math.floor(m / 60)}:${String(Math.floor(m % 60)).padStart(2, '0')}:${String(Math.round((m % 1) * 60) % 60).padStart(2, '0')}`
  const carbs = Math.round(60 + (watts - 160) * 0.6)
  return {
    splits: [
      { leg: 'Swim', t: '36:00', sport: 'swim' as const },
      { leg: 'T1', t: '3:12', sport: null },
      { leg: 'Bike', t: fmt(bikeMin), sport: 'bike' as const },
      { leg: 'T2', t: '2:00', sport: null },
      { leg: 'Run', t: fmt(runMin), sport: 'run' as const },
    ],
    total: fmt(total),
    runFade: fade > 0.5 ? `+${Math.round(fade)} min run fade` : 'no run fade',
    fuel: [
      { h: 'Hour 1', where: 'Bike', carbs: carbs, fluid: 700, sodium: 450 },
      { h: 'Hour 2', where: 'Bike', carbs: carbs + 5, fluid: 750, sodium: 500 },
      { h: 'Hour 3', where: 'Bike → run', carbs: carbs - 10, fluid: 650, sodium: 450 },
      { h: 'Hour 4', where: 'Run', carbs: 50, fluid: 500, sodium: 400 },
    ],
  }
}

/* ───────────── plan vs actual for the threshold run ───────────── */

/** Each planned step with its target band (pace, s/km) and the lap actually run. */
export const PLAN_ACTUAL = [
  { name: 'Warm-up', min: 15, lo: 315, hi: 340, act: 326, rep: false },
  { name: 'Rep 1', min: 4.6, lo: 270, hi: 284, act: 279, rep: true },
  { name: 'Jog', min: 3, lo: 350, hi: 400, act: 372, rep: false },
  { name: 'Rep 2', min: 4.6, lo: 270, hi: 284, act: 276, rep: true },
  { name: 'Jog', min: 3, lo: 350, hi: 400, act: 380, rep: false },
  { name: 'Rep 3', min: 4.6, lo: 270, hi: 284, act: 268, rep: true },
  { name: 'Cool-down', min: 10, lo: 340, hi: 380, act: 352, rep: false },
]

/* ───────────── squad pulse ───────────── */

export const SQUAD: { who: string; initials: string; hue: number; h: number; mix: Record<string, number> }[] = [
  { who: 'You', initials: 'YO', hue: 8, h: 9.4, mix: { swim: 0.2, bike: 0.45, run: 0.35 } },
  { who: 'Maya', initials: 'MA', hue: 280, h: 6.1, mix: { run: 0.85, bike: 0.15 } },
  { who: 'Andrei', initials: 'AN', hue: 160, h: 8.2, mix: { bike: 0.8, run: 0.2 } },
  { who: 'Ioana', initials: 'IO', hue: 200, h: 7.0, mix: { swim: 0.5, run: 0.3, bike: 0.2 } },
]
/** Combined minutes per day this week (Mon–Thu done, so far). */
export const SQUAD_TRACE = [210, 395, 160, 450]

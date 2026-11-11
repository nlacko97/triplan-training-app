/**
 * One-line definitions behind every <MetricTerm k="…"> in the app, keyed by
 * metric id. `article` is the published Learn slug that explains it; until that
 * article exists, `article` is null and `pending` names the planned slug. The
 * Learn unit test fails when an article link breaks, or when a pending article
 * is published but not linked.
 *
 * Definitions describe what TriPlan shows (written from the code), in plain
 * words, one sentence or two. The /learn/glossary page is generated from this.
 */

export type GlossaryGroup = 'load' | 'power' | 'run' | 'swim' | 'heart' | 'recovery' | 'watch' | 'session'

export type GlossaryEntry = {
  /** Display name, with the abbreviation the app uses. */
  term: string
  /** One sentence, ≤ ~25 words. */
  short: string
  group: GlossaryGroup
  article: string | null
  /** Planned slug when the article isn't written yet. */
  pending?: string
}

export const GLOSSARY_GROUPS: Record<GlossaryGroup, string> = {
  load: 'Load and fitness',
  power: 'Bike power',
  run: 'Running',
  swim: 'Swimming',
  heart: 'Heart rate',
  recovery: 'Recovery and sleep',
  watch: 'Watch estimates',
  session: 'Sessions and records',
}

export const GLOSSARY: Record<string, GlossaryEntry> = {
  // ── Load and fitness ──────────────────────────────────────────────────────
  ctl: { group: 'load', term: 'Fitness (CTL)', article: 'ctl-atl-tsb', short: 'Your daily training load averaged over about six weeks, recent days counting a little more. It rises slowly and falls slowly.' },
  atl: { group: 'load', term: 'Fatigue (ATL)', article: 'ctl-atl-tsb', short: 'Your daily training load averaged over about a week. It jumps after hard days and drops within days of rest.' },
  tsb: { group: 'load', term: 'Form (TSB)', article: 'ctl-atl-tsb', short: 'Fitness minus fatigue. Negative while you are building, positive when you are rested.' },
  tss: { group: 'load', term: 'Training load (TSS)', article: 'training-load', short: 'One number for how hard a session was, from its duration and intensity. An hour at threshold scores 100.' },
  'hr-load': { group: 'load', term: 'Heart-rate load (HRSS)', article: 'training-load', short: 'Training load from heart rate when there is no power or pace: hard minutes count more, an hour at threshold heart rate scores 100.' },
  'pace-load': { group: 'load', term: 'Pace load', article: 'training-load', short: 'Training load from your pace against threshold pace (runs use grade-adjusted pace). An hour at threshold scores 100.' },
  'ramp-rate': { group: 'load', term: 'Ramp rate', article: 'ramp-rate', short: 'How many points your fitness (CTL) gained over the last week. Steady climbs build; sudden jumps are where trouble tends to start.' },
  'load-ratio': { group: 'load', term: 'This week vs usual', article: 'ramp-rate', short: 'Your fatigue (ATL) divided by your fitness (CTL): this week\'s pace against your usual week. Near 1.0 is usual; well above is a jump.' },

  // ── Bike power ────────────────────────────────────────────────────────────
  ftp: { group: 'power', term: 'FTP', article: 'ftp', short: 'Functional threshold power: roughly the highest power you can hold for about an hour. Your power zones and load hang off it.' },
  np: { group: 'power', term: 'Normalized power (NP)', article: 'normalized-power', short: 'The steady power that would have cost your body about the same as the surges you actually rode.' },
  if: { group: 'power', term: 'Intensity factor (IF)', article: 'normalized-power', short: 'Normalized power as a fraction of your FTP. 1.00 means a threshold effort; easy rides sit well below it.' },
  vi: { group: 'power', term: 'Variability index (VI)', article: 'normalized-power', short: 'Normalized power divided by average power. Close to 1.00 means steady riding; higher means surges and coasting.' },
  'sweet-spot': { group: 'power', term: 'Sweet spot', article: 'normalized-power', short: 'Hard tempo just below threshold power: a popular, time-efficient intensity that is still easy to overdo.' },
  'power-curve': { group: 'power', term: 'Power curve', article: 'power-curves', short: 'Your best average power for every duration, from 5 seconds to hours. Its shape shows whether you are a sprinter or a diesel.' },

  // ── Running ───────────────────────────────────────────────────────────────
  'threshold-pace': { group: 'run', term: 'Threshold pace', article: 'threshold-pace', short: 'The fastest pace you can hold before fatigue starts running away from you. Your run zones and run load are built on it.' },
  'critical-speed': { group: 'run', term: 'Critical speed (CS)', article: 'threshold-pace', short: 'The boundary pace between running that settles into a steady state and running that ends in exhaustion.' },
  gap: { group: 'run', term: 'Grade-adjusted pace (GAP)', article: 'grade-adjusted-pace', short: 'Your pace converted to what the same effort would give on flat ground, so hilly runs compare fairly.' },
  cadence: { group: 'run', term: 'Cadence', article: 'running-dynamics', short: 'Steps per minute when running (both feet), pedal revolutions per minute on the bike.' },
  'ground-contact': { group: 'run', term: 'Ground contact time', article: 'running-dynamics', short: 'How long each foot stays on the ground per step, in milliseconds. TriPlan judges it against your usual value at that pace.' },
  'vertical-oscillation': { group: 'run', term: 'Vertical oscillation', article: 'running-dynamics', short: 'How far your body bounces up and down with each step, in centimetres.' },
  'vertical-ratio': { group: 'run', term: 'Vertical ratio', article: 'running-dynamics', short: 'Bounce divided by step length, as a percentage. Lower means more of your movement goes forward.' },
  'step-length': { group: 'run', term: 'Step length', article: 'running-dynamics', short: 'The distance covered by one step. With cadence it makes your speed.' },
  'gct-balance': { group: 'run', term: 'Ground contact balance', article: 'running-dynamics', short: 'Left versus right foot ground contact time, as a percentage. Small, stable imbalances are normal.' },
  'run-power': { group: 'run', term: 'Running power', article: 'running-power', short: "Your watch's estimate of running power in watts. Useful within one device; not comparable to bike power." },

  // ── Swimming ──────────────────────────────────────────────────────────────
  css: { group: 'swim', term: 'CSS', article: 'css', short: 'Critical swim speed: the pace per 100 m you could hold on a long swim without fading. Your swim zones hang off it.' },
  swolf: { group: 'swim', term: 'SWOLF', article: 'swim-metrics', short: 'Seconds plus strokes for one pool length. Lower is better, but only compare it in the same pool.' },
  'stroke-rate': { group: 'swim', term: 'Stroke rate', article: 'swim-metrics', short: 'Arm strokes per minute while swimming.' },
  'distance-per-stroke': { group: 'swim', term: 'Distance per stroke', article: 'swim-metrics', short: 'How far you travel with each stroke. A longer stroke at the same rate means a faster swim.' },

  // ── Heart rate ────────────────────────────────────────────────────────────
  lthr: { group: 'heart', term: 'Threshold heart rate (LTHR)', article: 'threshold-hr', short: 'Roughly your average heart rate in an all-out effort of about an hour. Heart-rate zones and heart-rate load are set from it.' },
  'hr-zones': { group: 'heart', term: 'Heart-rate zones', article: 'threshold-hr', short: 'Bands of heart rate set from your threshold heart rate, so easy, steady and hard mean the same thing every day.' },
  'max-hr': { group: 'heart', term: 'Max heart rate', article: 'threshold-hr', short: 'The highest heart rate you reach in an all-out effort. It differs between people and sports, and fatigue can lower it.' },
  decoupling: { group: 'heart', term: 'Aerobic decoupling', article: 'decoupling-durability', short: 'How far heart rate drifted against pace or power from the first half of a steady session to the second. Under 5% reads as durable.' },
  durability: { group: 'heart', term: 'Durability', article: 'decoupling-durability', short: 'How well your engine holds its output and efficiency as a long session goes on.' },
  ef: { group: 'heart', term: 'Efficiency factor (EF)', article: 'efficiency-factor', short: 'Output per heartbeat: power (or speed) divided by heart rate. At the same effort, a rising EF over months means fitter.' },
  'polarization-index': { group: 'heart', term: 'Polarization index', article: 'polarization-index', short: 'How much of the time sat at the easy and hard ends rather than the middle. Above 2.0 counts as polarized.' },
  'time-in-zone': { group: 'heart', term: 'Time in zone', article: 'polarization-index', short: 'How a session or week split across your intensity zones, by heart rate, power or pace.' },

  // ── Recovery and sleep ────────────────────────────────────────────────────
  hrv: { group: 'recovery', term: 'HRV (rMSSD)', article: 'hrv', short: 'How much the time between heartbeats varies at rest, in milliseconds. Read the 7-day trend against your own normal, not one morning.' },
  'resting-hr': { group: 'recovery', term: 'Resting heart rate', article: 'resting-hr', short: 'Your heart rate fully at rest, usually measured overnight. A rise of several beats over days, with other signs, can mean fatigue or illness.' },
  readiness: { group: 'recovery', term: 'Readiness', article: 'readiness', short: "TriPlan's recovery score: your 7-day HRV and resting heart rate against your own 60-day normal, plus last night's sleep." },
  'sleep-duration': { group: 'recovery', term: 'Sleep duration', article: 'sleep', short: 'How long your watch thinks you slept. Watches are good at this, though they can count lying awake as sleep.' },
  'sleep-score': { group: 'recovery', term: 'Sleep score', article: 'sleep', short: "Your watch's 0–100 summary of last night. Its recipe is the manufacturer's own, so compare it only with itself." },
  'sleep-stages': { group: 'recovery', term: 'Sleep stages', article: 'sleep', short: "Light, deep and REM sleep as your watch estimates them. Stage estimates are the least reliable part of a watch's sleep data." },
  soreness: { group: 'recovery', term: 'Soreness', article: 'overreaching', short: 'How sore you said you felt. Your own ratings are some of the most sensitive fatigue signals there are.' },
  weight: { group: 'recovery', term: 'Weight', article: 'energy-availability', short: 'Body weight from your scale or watch. Day-to-day swings are mostly water; trends over weeks are what count.' },

  // ── Watch estimates ───────────────────────────────────────────────────────
  vo2max: { group: 'watch', term: 'VO₂max (watch)', article: 'watch-vo2max', short: "Your watch's estimate of your maximal oxygen uptake, from pace or power against heart rate. Good for trends, rough as an absolute." },
  'training-effect': { group: 'watch', term: 'Training effect', article: 'garmin-metrics', short: "Your watch's 0–5 estimate of what a session did for aerobic and anaerobic fitness, from the Firstbeat model." },
  'body-battery': { group: 'watch', term: 'Body Battery', article: 'garmin-metrics', short: "Garmin's 0–100 energy estimate, drained by activity and stress and refilled by rest, from heart rate and HRV." },
  stress: { group: 'watch', term: 'Stress', article: 'garmin-metrics', short: "Garmin's 0–100 stress level from heart rate and HRV while you are still. It can't tell excitement or caffeine from worry." },
  'training-status': { group: 'watch', term: 'Training status', article: 'garmin-metrics', short: "Your watch's label for recent training, such as productive or overreaching, from its load and VO₂max trends." },
  spo2: { group: 'watch', term: 'SpO₂', article: 'garmin-metrics', short: 'Blood oxygen saturation from the optical sensor. Wrist readings are noisy; treat odd values with caution.' },
  respiration: { group: 'watch', term: 'Respiration rate', article: 'garmin-metrics', short: 'Breaths per minute, usually measured overnight. A rise from your normal can come with illness.' },
  steps: { group: 'watch', term: 'Steps', article: 'garmin-metrics', short: 'Daily step count. Useful context for recovery days; not training load.' },

  // ── Sessions and records ──────────────────────────────────────────────────
  rpe: { group: 'session', term: 'RPE', article: 'session-rpe', short: 'Rating of perceived exertion: how hard the session felt, from 1 (very easy) to 10 (maximal).' },
  'session-rpe': { group: 'session', term: 'Session RPE', article: 'session-rpe', short: 'How hard the whole session felt multiplied by its minutes: a simple, valid training load that needs no device.' },
  'moving-time': { group: 'session', term: 'Moving time', article: 'moving-time', short: 'Time spent actually moving, with stops removed. All TriPlan paces use it; elapsed time is kept separately.' },
  elevation: { group: 'session', term: 'Elevation gain', article: 'elevation', short: "Total climbing. TriPlan prefers your watch's own value; other sources can over-read flat runs several times over." },
  carbs: { group: 'session', term: 'Carbs burned', article: 'carbs-per-hour', short: 'An estimate of the carbohydrate the session used. What you can absorb per hour is much lower, which is why fuelling plans start early.' },
  energy: { group: 'session', term: 'Energy (kJ, kcal)', article: 'fuel-for-the-work', short: 'Work done in kilojoules (from power) and an estimated calorie burn. On the bike, kJ and kcal come out roughly equal.' },
  'personal-records': { group: 'session', term: 'Personal records', article: 'personal-records', short: 'Your best efforts over standard durations and distances, cleaned of GPS and power glitches before they count.' },
}

export function glossaryEntry(key: string): GlossaryEntry | null {
  return GLOSSARY[key] ?? null
}

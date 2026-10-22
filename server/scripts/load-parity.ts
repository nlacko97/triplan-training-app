/**
 * Compare the in-house load engine (Garmin data) with intervals.icu.
 *
 *   npx tsx server/scripts/load-parity.ts --user <id> [--from YYYY-MM-DD] [--out path.md]
 *
 * Joins garmin_activities to intervals_icu_workouts on the Garmin activity id
 * (intervals stores it as raw.external_id) and reports, per load model, how
 * close our number is to intervals' power_load / pace_load / hr_load, plus the
 * inputs (moving time, NP, GAP), coverage gaps, and the daily CTL/ATL series
 * built from our loads vs intervals' wellness values. Read-only.
 */
import 'dotenv/config'
import fs from 'node:fs'
import path from 'node:path'
import { and, eq, gte, isNull } from 'drizzle-orm'
import { useDb, schema } from '../db/client'
import { buildFitnessSeries, type FitnessAnchor } from '../services/insights/fitness'
import type { ComputedLoad, LoadVariants } from '../../shared/load'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const num = (v: unknown): number | null => {
  const x = typeof v === 'string' ? Number(v) : v
  return typeof x === 'number' && Number.isFinite(x) ? x : null
}

type Pair = { date: string; gid: string; type: string; ours: number; theirs: number; extra?: string }

function stats(pairs: Pair[]) {
  if (!pairs.length) return null
  const d = pairs.map((p) => p.ours - p.theirs)
  const absd = d.map(Math.abs)
  const rel = pairs.filter((p) => p.theirs >= 10).map((p) => Math.abs(p.ours - p.theirs) / p.theirs)
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length
  const sumOurs = pairs.reduce((s, p) => s + p.ours, 0)
  const sumTheirs = pairs.reduce((s, p) => s + p.theirs, 0)
  return {
    n: pairs.length,
    bias: mean(d),
    mae: mean(absd),
    within2: absd.filter((x) => x <= 2).length / pairs.length,
    within5pct: rel.length ? rel.filter((x) => x <= 0.05).length / rel.length : null,
    totalRatio: sumTheirs ? sumOurs / sumTheirs : null,
  }
}

const pct = (v: number | null | undefined) => (v === null || v === undefined ? '–' : `${Math.round(v * 100)}%`)
const f1 = (v: number | null | undefined) => (v === null || v === undefined ? '–' : v.toFixed(1))

async function main() {
  const userId = arg('--user')
  if (!userId) throw new Error('--user <id> required')
  const from = arg('--from') ?? '2000-01-01'
  const db = useDb()

  const garmin = await db
    .select()
    .from(schema.garminActivities)
    .where(and(eq(schema.garminActivities.userId, userId), isNull(schema.garminActivities.deletedAt), gte(schema.garminActivities.activityDate, from)))
  const intervals = await db
    .select({ externalId: schema.intervalsIcuWorkouts.externalId, date: schema.intervalsIcuWorkouts.workoutDate, raw: schema.intervalsIcuWorkouts.raw })
    .from(schema.intervalsIcuWorkouts)
    .where(and(eq(schema.intervalsIcuWorkouts.userId, userId), isNull(schema.intervalsIcuWorkouts.deletedAt), gte(schema.intervalsIcuWorkouts.workoutDate, from)))

  // intervals keys an activity by Garmin id + file_sport_index (multisport legs
  // share the parent's id: 0 swim, 1 T1, 2 bike …). Garmin legs get the same key
  // from their start order within the parent.
  const byKey = new Map<string, (typeof intervals)[number]>()
  for (const w of intervals) {
    const r = (w.raw ?? {}) as Record<string, unknown>
    if (r.external_id !== undefined && r.external_id !== null) byKey.set(`${r.external_id}#${r.file_sport_index ?? 0}`, w)
  }
  const legRank = new Map<string, number>()
  const legsByParent = new Map<string, typeof garmin>()
  for (const g of garmin) {
    const parent = (g.summary as Record<string, unknown>).parentId
    if (parent == null) continue
    legsByParent.set(String(parent), [...(legsByParent.get(String(parent)) ?? []), g])
  }
  for (const legs of legsByParent.values()) {
    legs
      .sort((a, b) => String(a.summary.startTimeGMT).localeCompare(String(b.summary.startTimeGMT)))
      .forEach((g, i) => legRank.set(g.garminActivityId, i))
  }
  const keyOf = (g: (typeof garmin)[number]) => {
    const parent = (g.summary as Record<string, unknown>).parentId
    return parent == null ? `${g.garminActivityId}#0` : `${parent}#${legRank.get(g.garminActivityId)}`
  }

  const chosen: Pair[] = []
  const power: Pair[] = []
  const pace: Pair[] = []
  const hr: Pair[] = []
  const moving: Pair[] = []
  const np: Pair[] = []
  const gap: Pair[] = []
  let choiceMismatch = 0
  const choiceMismatchExamples: string[] = []
  const garminOnly: string[] = []
  const duplicates: string[] = []
  const matched = new Set<string>()

  for (const g of garmin) {
    const c = (g.computed ?? {}) as Partial<ComputedLoad> & { skipped?: string }
    if (c.skipped === 'multisport parent') continue
    const w = byKey.get(keyOf(g))
    const s = g.summary as Record<string, unknown>
    if (c.skipped === 'duplicate') {
      duplicates.push(`${g.activityDate} ${g.typeKey} ${s.activityName ?? ''}${w ? ' (intervals has it too)' : ''}`)
      if (w) matched.add(w.externalId + '#' + ((w.raw as Record<string, unknown>)?.file_sport_index ?? 0))
      continue
    }
    if (!w) {
      garminOnly.push(`${g.activityDate} ${g.typeKey} ${s.activityName ?? ''} (load ${c.load ?? '–'})`)
      continue
    }
    const r = (w.raw ?? {}) as Record<string, unknown>
    matched.add(w.externalId + '#' + (r.file_sport_index ?? 0))
    const date = String(g.activityDate)
    const type = g.typeKey ?? '?'
    const base = { date, gid: g.garminActivityId, type }
    const icuLoad = num(r.icu_training_load)
    const pl = num(r.power_load)
    const pcl = num(r.pace_load)
    const hl = num(r.hr_load)
    // Which model intervals counted: the variant equal to icu_training_load.
    const icuType = icuLoad === null ? null : icuLoad === pl ? 'power' : icuLoad === pcl ? 'pace' : icuLoad === hl ? 'hr' : 'other'
    const v: LoadVariants = c.variants ?? {}
    const counted = icuType && icuType !== 'other' ? v[icuType] : undefined
    if (icuLoad !== null && counted) chosen.push({ ...base, ours: counted.load, theirs: icuLoad, extra: icuType! })
    if (icuType && c.loadType && icuType !== c.loadType && icuType !== 'other') {
      choiceMismatch++
      if (choiceMismatchExamples.length < 8) choiceMismatchExamples.push(`${date} ${type}: intervals ${icuType} ${icuLoad}, ours ${c.loadType} ${c.load}`)
    }
    if (pl !== null && v.power) power.push({ ...base, ours: v.power.load, theirs: pl })
    if (pcl !== null && v.pace) pace.push({ ...base, ours: v.pace.load, theirs: pcl })
    if (hl !== null && v.hr) hr.push({ ...base, ours: v.hr.load, theirs: hl })
    const gm = num(s.movingDuration)
    const im = num(r.moving_time)
    if (gm !== null && im !== null) moving.push({ ...base, ours: gm, theirs: im })
    const gnp = num(s.normPower)
    const inp = num(r.icu_weighted_avg_watts)
    if (gnp !== null && inp !== null) np.push({ ...base, ours: gnp, theirs: inp })
    const ggap = num(s.avgGradeAdjustedSpeed)
    const igap = num(r.gap)
    if (ggap !== null && igap !== null) gap.push({ ...base, ours: 1000 / ggap, theirs: 1000 / igap })
  }
  const intervalsOnly = intervals
    .filter((w) => !matched.has(w.externalId + '#' + ((w.raw as Record<string, unknown>)?.file_sport_index ?? 0)))
    .map((w) => {
      const r = (w.raw ?? {}) as Record<string, unknown>
      return `${w.date} ${r.type} ${r.name ?? ''} [${r.source ?? '?'}] (load ${r.icu_training_load ?? '–'})`
    })

  // ── CTL / ATL: our loads vs intervals wellness ──────────────────────────
  const wellness = await db
    .select({ date: schema.intervalsIcuWellness.entryDate, payload: schema.intervalsIcuWellness.payload })
    .from(schema.intervalsIcuWellness)
    .where(and(eq(schema.intervalsIcuWellness.userId, userId), gte(schema.intervalsIcuWellness.entryDate, from)))
  const icuDaily = new Map<string, { ctl: number; atl: number }>()
  for (const w of wellness) {
    const ctl = num(w.payload.ctl)
    const atl = num(w.payload.atl)
    if (ctl !== null && atl !== null) icuDaily.set(String(w.date), { ctl, atl })
  }
  const dailyLoad = new Map<string, number>()
  for (const g of garmin) {
    const l = num((g.computed as Record<string, unknown> | null)?.load)
    if (l !== null) dailyLoad.set(String(g.activityDate), (dailyLoad.get(String(g.activityDate)) ?? 0) + l)
  }
  // Only intervals-only activities that Garmin never saw (e.g. MyWhoosh rides) — add their
  // intervals load so the CTL test isolates formula error from coverage gaps.
  const dailyLoadWithGaps = new Map(dailyLoad)
  for (const w of intervals) {
    if (matched.has(w.externalId + '#' + ((w.raw as Record<string, unknown>)?.file_sport_index ?? 0))) continue
    const l = num((w.raw as Record<string, unknown> | null)?.icu_training_load)
    if (l !== null && w.date) dailyLoadWithGaps.set(String(w.date), (dailyLoadWithGaps.get(String(w.date)) ?? 0) + l)
  }
  const dates = [...icuDaily.keys()].sort()
  const ctlReport: string[] = []
  if (dates.length > 60) {
    const seedDate = dates[0]!
    const seed = icuDaily.get(seedDate)!
    const end = dates[dates.length - 1]!
    const run = (loads: Map<string, number>, anchors: Map<string, FitnessAnchor>) =>
      buildFitnessSeries({ startDate: seedDate, endDate: end, inputs: { dailyLoad: loads, wellnessAnchors: anchors, activityAnchors: new Map() } })
    const seeded = new Map<string, FitnessAnchor>([[seedDate, seed]])
    const variants: Array<[string, ReturnType<typeof run>]> = [
      ['Garmin loads only, seeded from intervals on day 1', run(dailyLoad, seeded)],
      ['Garmin loads + intervals-only activities, seeded', run(dailyLoadWithGaps, seeded)],
      ['Garmin loads only, cold start at 0 (a new user)', run(dailyLoad, new Map())],
    ]
    ctlReport.push(`Series ${seedDate} → ${end} (${dates.length} days with intervals CTL).`, '')
    ctlReport.push('| Series | CTL mean abs diff | CTL max abs diff | ATL mean abs diff | Last 90 d CTL mean abs diff | Today: ours vs intervals CTL |')
    ctlReport.push('|---|---|---|---|---|---|')
    for (const [label, series] of variants) {
      const diffs: number[] = []
      const atlDiffs: number[] = []
      const recent: number[] = []
      const cutoff = dates[Math.max(0, dates.length - 90)]!
      let last = ''
      for (const p of series) {
        const i = icuDaily.get(p.date)
        if (!i) continue
        diffs.push(Math.abs(p.ctl - i.ctl))
        atlDiffs.push(Math.abs(p.atl - i.atl))
        if (p.date >= cutoff) recent.push(Math.abs(p.ctl - i.ctl))
        last = `${p.ctl.toFixed(1)} vs ${i.ctl.toFixed(1)}`
      }
      const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN)
      ctlReport.push(`| ${label} | ${f1(mean(diffs))} | ${f1(Math.max(...diffs))} | ${f1(mean(atlDiffs))} | ${f1(mean(recent))} | ${last} |`)
    }
  }

  // ── report ───────────────────────────────────────────────────────────────
  const line = (label: string, p: Pair[], unit = '') => {
    const s = stats(p)
    return s
      ? `| ${label} | ${s.n} | ${f1(s.bias)}${unit} | ${f1(s.mae)}${unit} | ${pct(s.within2)} | ${pct(s.within5pct)} | ${s.totalRatio ? s.totalRatio.toFixed(3) : '–'} |`
      : `| ${label} | 0 | | | | | |`
  }
  const bySport = (p: Pair[], re: RegExp) => p.filter((x) => re.test(x.type))
  const worst = [...chosen].sort((a, b) => Math.abs(b.ours - b.theirs) - Math.abs(a.ours - a.theirs)).slice(0, 15)

  const out = [
    `# Load parity: in-house engine (Garmin) vs intervals.icu`,
    ``,
    `User ${userId}, activities from ${from}. Generated ${new Date().toISOString()}.`,
    ``,
    `Garmin activities: ${garmin.length}; matched to intervals: ${matched.size}; Garmin-only: ${garminOnly.length}; intervals-only: ${intervalsOnly.length}; device duplicates dropped: ${duplicates.length}.`,
    ``,
    `## Per-activity load`,
    ``,
    `"Counted load" compares the model intervals actually used for that activity. Bias = mean(ours − intervals). Total ratio = Σours / Σintervals.`,
    ``,
    `| Comparison | n | Bias | Mean abs diff | Within ±2 | Within ±5% (loads ≥10) | Total ratio |`,
    `|---|---|---|---|---|---|---|`,
    line('Counted load (all)', chosen),
    line('  · runs', bySport(chosen, /run/)),
    line('  · rides', bySport(chosen, /cycl|bik|ride/)),
    line('  · swims', bySport(chosen, /swim/)),
    line('  · other', chosen.filter((x) => !/run|cycl|bik|ride|swim/.test(x.type))),
    line('Power load', power),
    line('Pace load (runs)', bySport(pace, /run/)),
    line('Pace load (swims)', bySport(pace, /swim/)),
    line('HR load (all)', hr),
    line('  · HR load runs', bySport(hr, /run/)),
    line('  · HR load rides', bySport(hr, /cycl|bik|ride/)),
    line('  · HR load swims', bySport(hr, /swim/)),
    line('  · HR load other', hr.filter((x) => !/run|cycl|bik|ride|swim/.test(x.type))),
    ``,
    `Model choice differs from intervals on ${choiceMismatch} activities.${choiceMismatchExamples.length ? ' Examples:' : ''}`,
    ...choiceMismatchExamples.map((e) => `- ${e}`),
    ``,
    `## Inputs`,
    ``,
    `| Input | n | Bias | Mean abs diff | Within ±2 | Within ±5% | Total ratio |`,
    `|---|---|---|---|---|---|---|`,
    line('Moving time (s)', moving),
    line('NP (W): Garmin vs intervals', np),
    line('GAP (s/km): Garmin vs intervals', gap),
    ``,
    `## Fitness (CTL / ATL)`,
    ``,
    ...ctlReport,
    ``,
    `## Largest per-activity differences (counted load)`,
    ``,
    `| Date | Type | Model | Ours | intervals | Garmin id |`,
    `|---|---|---|---|---|---|`,
    ...worst.map((p) => `| ${p.date} | ${p.type} | ${p.extra} | ${Math.round(p.ours)} | ${p.theirs} | ${p.gid} |`),
    ``,
    `## Coverage`,
    ``,
    `### In intervals but not Garmin (${intervalsOnly.length})`,
    ...intervalsOnly.slice(0, 40).map((s) => `- ${s}`),
    intervalsOnly.length > 40 ? `- … ${intervalsOnly.length - 40} more` : '',
    ``,
    `### Device duplicates dropped (${duplicates.length})`,
    ...duplicates.slice(0, 30).map((d) => `- ${d}`),
    ``,
    `### In Garmin but not intervals (${garminOnly.length})`,
    ...garminOnly.slice(0, 40).map((s) => `- ${s}`),
    garminOnly.length > 40 ? `- … ${garminOnly.length - 40} more` : '',
  ].join('\n')

  const file = arg('--out') ?? `tmp/analyses/load-parity-${userId.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.md`
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, out)
  console.log(out.split('## Largest')[0])
  console.log(`\nWritten to ${file}`)
  process.exit(0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

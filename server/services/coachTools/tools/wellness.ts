import { z } from 'zod/v4'
import { defineTool } from '../types'
import { resolveWindow, windowInput } from '../inputs'
import { addDays, compact, isNum, mean, mondayOf, round } from '../format'
import { computeReadinessDetail, READINESS_HISTORY_DAYS, type ReadinessInput } from '~~/shared/readiness'
import type { GarminDay } from '~~/shared/types/garmin'

const num = (v: unknown) => (isNum(v) ? v : null)

type Day = ReadinessInput & {
  date: string
  garminHrvStatus: string | null
  bodyBatteryMax: number | null
  stressAvg: number | null
  sleepNeedMin: number | null
  deepMin: number | null
  fatigue: number | null
  soreness: number | null
  mood: number | null
}

/** intervals.icu wellness first (what the app scores readiness on), Garmin fills the gaps. */
function mergeDay(date: string, iw: Record<string, unknown> | undefined, g: GarminDay | undefined): Day {
  return {
    date,
    hrvRmssd: num(iw?.hrvRmssd) ?? g?.hrv?.lastNightAvg ?? null,
    restingHr: num(iw?.restingHr) ?? g?.restingHr ?? null,
    sleepScore: num(iw?.sleepScore) ?? g?.sleep?.score ?? null,
    sleepDurationSec: num(iw?.sleepDurationSec) ?? g?.sleep?.durationSec ?? null,
    garminHrvStatus: g?.hrv?.status ?? null,
    bodyBatteryMax: g?.bodyBattery?.max ?? null,
    stressAvg: g?.stress?.avg ?? null,
    sleepNeedMin: g?.sleep?.needMin ?? null,
    deepMin: g?.sleep?.deepSec != null ? Math.round(g.sleep.deepSec / 60) : null,
    fatigue: num(iw?.fatigue),
    soreness: num(iw?.soreness),
    mood: num(iw?.mood),
  }
}

function metricView(m: ReturnType<typeof computeReadinessDetail>['components']['hrv']) {
  return {
    latest: round(m.latest),
    mean7d: round(m.rollingMean, 1),
    baseline60d: m.baselineMean != null ? `${round(m.baselineMean, 1)} ± ${round(m.baselineSd, 1)}` : null,
    normalRange: m.normalLow != null ? `${round(m.normalLow)}–${round(m.normalHigh)}` : null,
    status: m.status,
    deltaPct: round(m.deltaPct, 1),
  }
}

export const getWellnessTrend = defineTool({
  name: 'get_wellness_trend',
  kind: 'read',
  description:
    'Recovery picture for a window (default 14 days): HRV (rMSSD) and resting HR as a 7-day mean against the 60-day baseline ± 0.75 SD, ' +
    'sleep, a readiness score with a staleness flag, Garmin HRV status / body battery / stress / sleep need, and subjective fatigue, ' +
    'soreness and mood (mood 1 = great … 4 = bad). Windows over 21 days are returned as weekly averages. ' +
    'Readiness is stale when today has no wellness yet: say so instead of reading it as today.',
  input: z.object(windowInput),
  async handler(input, { data }) {
    const w = resolveWindow(input, data.today, 14, 120)
    const histFrom = addDays(w.to, -(READINESS_HISTORY_DAYS - 1))
    const from = histFrom < w.from ? histFrom : w.from
    const [iw, garmin] = await Promise.all([data.listWellness(from, w.to), data.listGarminDays(from, w.to)])
    const iwBy = new Map(iw.map((r) => [r.date, r.payload]))
    const gBy = new Map(garmin.map((g) => [g.date, g]))
    const dates = [...new Set([...iwBy.keys(), ...gBy.keys()])].sort()
    const days = dates.map((d) => mergeDay(d, iwBy.get(d), gBy.get(d)))
    if (!days.length) return { window: w, error: 'no wellness data in this window (intervals.icu / Garmin not synced)' }

    const detail = computeReadinessDetail(
      days.filter((d) => d.date <= w.to),
      { today: data.today },
    )
    const inWindow = days.filter((d) => d.date >= w.from && d.date <= w.to)
    const sleepH = inWindow.map((d) => d.sleepDurationSec).filter(isNum).map((s) => s / 3600)
    const latestG = garmin.filter((g) => g.date <= w.to).at(-1)

    const cols = ['date', 'hrv', 'rhr', 'sleepH', 'sleepScore', 'garminHrv', 'bbMax', 'stress', 'fatigue', 'soreness', 'mood']
    const row = (label: string, ds: Day[]) => {
      const avg = (f: (d: Day) => number | null, digits = 0) => round(mean(ds.map(f).filter(isNum)), digits)
      const statuses = ds.map((d) => d.garminHrvStatus).filter(Boolean)
      return [
        label,
        avg((d) => d.hrvRmssd),
        avg((d) => d.restingHr),
        avg((d) => (d.sleepDurationSec != null ? d.sleepDurationSec / 3600 : null), 1),
        avg((d) => d.sleepScore),
        statuses.at(-1) ?? null,
        avg((d) => d.bodyBatteryMax),
        avg((d) => d.stressAvg),
        avg((d) => d.fatigue),
        avg((d) => d.soreness),
        avg((d) => d.mood, 1),
      ]
    }
    let rows: (string | number | null)[][]
    let granularity: 'daily' | 'weekly' = 'daily'
    if (w.days > 21) {
      granularity = 'weekly'
      const byWeek = new Map<string, Day[]>()
      for (const d of inWindow) byWeek.set(mondayOf(d.date), [...(byWeek.get(mondayOf(d.date)) ?? []), d])
      rows = [...byWeek.entries()].map(([wk, ds]) => row(`wk ${wk}`, ds))
    } else rows = inWindow.map((d) => row(d.date, [d]))

    return compact({
      window: w,
      readiness: {
        score: detail.score,
        asOf: detail.asOfDate,
        stale: detail.isStale ? `${detail.daysStale} day(s) old: today's wellness has not synced` : null,
        hrv: metricView(detail.components.hrv),
        restingHr: metricView(detail.components.restingHr),
        note: 'HRV below range or RHR above range on the 7-day mean is the signal; one night is noise',
      },
      sleep: {
        avgH: round(mean(sleepH), 1),
        nightsUnder7h: sleepH.filter((h) => h < 7).length,
        nights: sleepH.length,
      },
      garminLatest: latestG
        ? {
            date: latestG.date,
            hrvStatus: latestG.hrv?.status,
            hrvWeeklyAvg: latestG.hrv?.weeklyAvg,
            hrvBalancedBand: latestG.hrv?.baselineLow != null ? `${latestG.hrv.baselineLow}–${latestG.hrv.baselineHigh}` : null,
            sleepNeedMin: latestG.sleep?.needMin,
            sleepNeedFeedback: latestG.sleep?.needFeedback,
            bodyBattery: latestG.bodyBattery ? `min ${latestG.bodyBattery.min} / max ${latestG.bodyBattery.max}` : null,
          }
        : null,
      granularity,
      cols,
      rows,
    })
  },
})

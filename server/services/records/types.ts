/**
 * PR wall response shapes (GET /api/stats/records). Type-only — the records
 * page imports these too.
 */

export type RecordCategory = 'bike' | 'run' | 'swim' | 'volume' | 'fitness'

/** How the value should be formatted. */
export type RecordUnit =
  | 'watts' // W
  | 'duration' // seconds → h:mm:ss (race-time style)
  | 'distance' // metres
  | 'hours' // seconds → "12.4 h"
  | 'load' // training load units
  | 'days'
  | 'ctl'

export type RecordSource = 'intervals-curve' | 'stream-curve' | 'activity' | 'fitness'

export type RecordValue = {
  value: number
  /** YYYY-MM-DD of the effort (week start for weekly records, end day for streaks). */
  date: string | null
  /** intervals.icu external id ("i123…", the /activities/:id route param) when the record is one activity. */
  activityId: string | null
  activityName: string | null
}

export type RecordPoint = { label: string; from: string; value: number | null }

export type RecordBadge = 'season-best' | 'all-time' | 'new-this-week'

export type RecordCard = {
  id: string
  category: RecordCategory
  label: string
  unit: RecordUnit
  /** 'lower' for times (faster = better); 'higher' otherwise. */
  better: 'higher' | 'lower'
  allTime: RecordValue | null
  season: RecordValue | null
  /** Best per quarter, oldest first — the progression sparkline. */
  progression: RecordPoint[]
  badges: RecordBadge[]
  source: RecordSource
  /** Short provenance / caveat line shown under the card. */
  note?: string
  /** Swim/run distance the record is for (metres) — lets the UI show pace. */
  distanceM?: number
}

export type RecordsResponse = {
  generatedAt: string
  season: { label: string; from: string; to: string }
  week: { from: string; to: string }
  curves: {
    /** Whether best-effort curves (intervals.icu, or our own from Garmin files) were available. */
    power: 'ok' | 'unavailable'
    run: 'ok' | 'unavailable'
    swim: 'ok' | 'unavailable'
  }
  records: RecordCard[]
}

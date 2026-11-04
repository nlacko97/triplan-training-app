/**
 * Garmin "Export Your Data" (GDPR zip) → the shapes the Personal API sync
 * stores. Pure and dependency-free: the browser uses `fitFileHeader` and the
 * file-name helpers while unzipping, the server uses the mappers.
 *
 * Layout and units verified against a real export (Nov 2025):
 *   DI_CONNECT/DI-Connect-Fitness/<email>_<n>_summarizedActivities.json
 *     → [{ summarizedActivitiesExport: [activity…] }]
 *   DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_*.zip → <email>_<fileId>.fit
 *     (the file id is NOT the activityId; FIT files are matched by start time)
 *   DI_CONNECT/DI-Connect-Aggregator/UDSFile_<from>_<to>.json → daily summaries
 *   DI_CONNECT/DI-Connect-Wellness/*_sleepData.json → one record per night
 * Export activities use epoch-ms timestamps, durations in ms, distance and
 * elevation in cm, and speeds divided by 10 (m/s × 10 ⁻¹).
 */

type Obj = Record<string, unknown>

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {})
const scale = (v: unknown, f: number): number | undefined => {
  const n = num(v)
  return n === null ? undefined : n * f
}

/* ───────────────────────── paths ───────────────────────── */

export const EXPORT_PATHS = {
  summaries: /DI-Connect-Fitness\/[^/]*summarizedActivities\.json$/i,
  uploadedZip: /DI-Connect-Uploaded-Files\/[^/]*\.zip$/i,
  uds: /DI-Connect-Aggregator\/UDSFile_[^/]*\.json$/i,
  sleep: /DI-Connect-Wellness\/[^/]*sleepData\.json$/i,
  hrZones: /DI-Connect-Wellness\/[^/]*heartRateZones\.json$/i,
} as const

/* ───────────────────────── FIT file_id ───────────────────────── */

/** Seconds between the Unix epoch and the FIT epoch (1989-12-31T00:00:00Z). */
const FIT_EPOCH_OFFSET_S = 631_065_600

/**
 * Reads the `file_id` message at the start of a FIT file: its `type`
 * (4 = activity) and `time_created`. Needs only the first ~100 bytes, so the
 * browser can peek at thousands of files without inflating them fully.
 * Null when the bytes are not a FIT file or the first message isn't file_id.
 */
export function fitFileHeader(b: Uint8Array): { type: number | null; timeCreatedMs: number | null } | null {
  if (b.length < 16) return null
  const headerSize = b[0]!
  if (headerSize !== 12 && headerSize !== 14) return null
  if (String.fromCharCode(b[8]!, b[9]!, b[10]!, b[11]!) !== '.FIT') return null
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let p = headerSize
  const defs = new Map<number, { global: number; little: boolean; fields: Array<{ num: number; size: number }>; size: number }>()
  for (let guard = 0; guard < 8 && p < b.length; guard++) {
    const h = b[p++]!
    if (h & 0x80) return null // compressed timestamp header: not expected before file_id
    const local = h & 0x0f
    if (h & 0x40) {
      if (p + 5 > b.length) return null
      const little = b[p + 1] === 0
      const global = dv.getUint16(p + 2, little)
      const n = b[p + 4]!
      p += 5
      const fields: Array<{ num: number; size: number }> = []
      let size = 0
      if (p + n * 3 > b.length) return null
      for (let i = 0; i < n; i++) {
        fields.push({ num: b[p]!, size: b[p + 1]! })
        size += b[p + 1]!
        p += 3
      }
      if (h & 0x20) {
        if (p >= b.length) return null
        const dn = b[p]!
        p += 1
        for (let i = 0; i < dn; i++) size += b[p + 1 + i * 3]!
        p += dn * 3
      }
      defs.set(local, { global, little, fields, size })
      continue
    }
    const def = defs.get(local)
    if (!def || p + def.size > b.length) return null
    if (def.global !== 0) return null
    let type: number | null = null
    let created: number | null = null
    let q = p
    for (const f of def.fields) {
      if (f.num === 0 && f.size === 1) type = b[q]!
      if (f.num === 4 && f.size === 4) created = dv.getUint32(q, def.little)
      q += f.size
    }
    return {
      type,
      timeCreatedMs: created !== null && created !== 0xffffffff ? (created + FIT_EPOCH_OFFSET_S) * 1000 : null,
    }
  }
  return null
}

/** Two activity starts closer than this are the same activity (FIT time_created vs summary start). */
export const FIT_MATCH_TOLERANCE_MS = 5000

/* ───────────────────────── activities ───────────────────────── */

const pad = (n: number) => String(n).padStart(2, '0')
/** Epoch ms → 'YYYY-MM-DD HH:MM:SS' read as UTC (Garmin's startTimeGMT / startTimeLocal format). */
export function garminTimestamp(ms: number): string {
  const d = new Date(ms)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
}

/** Garmin `eventTypeId` 1 = race; the Personal API sends `eventType.typeKey`. */
const EVENT_TYPE_KEYS: Record<number, string> = { 1: 'race', 2: 'training', 3: 'special_event', 4: 'transportation', 5: 'touring', 6: 'geocaching', 7: 'fitness_equipment', 8: 'uncategorized', 9: 'uncategorized' }

/**
 * One `summarizedActivitiesExport` entry → the Personal API activity-list
 * shape that `activityLoadFields`, `activityLocalDate` and
 * `normalizeGarminActivity` read. Null when the entry has no id or start.
 */
export function exportActivityToSummary(a: Obj): Obj | null {
  const id = a.activityId
  const startGmt = num(a.startTimeGmt) ?? num(a.beginTimestamp)
  const startLocal = num(a.startTimeLocal)
  if ((typeof id !== 'number' && typeof id !== 'string') || startGmt === null) return null
  const typeKey = typeof a.activityType === 'string' ? a.activityType : null
  const eventKey = num(a.eventTypeId) !== null ? EVENT_TYPE_KEYS[num(a.eventTypeId)!] : undefined
  const zones = (prefix: string): Obj => {
    const out: Obj = {}
    for (let i = 0; i <= 10; i++) {
      const v = num(a[`${prefix}${i}`])
      if (v !== null) out[`${prefix}${i}`] = v / 1000 // ms → s
    }
    return out
  }
  const rpe = num(a.workoutRpe)
  const summary: Obj = {
    activityId: typeof id === 'string' ? Number(id) : id,
    activityName: typeof a.name === 'string' ? a.name : null,
    activityType: { typeKey },
    eventType: eventKey ? { typeKey: eventKey } : undefined,
    startTimeGMT: garminTimestamp(startGmt),
    startTimeLocal: garminTimestamp(startLocal ?? startGmt),
    duration: scale(a.duration, 0.001),
    movingDuration: scale(a.movingDuration, 0.001),
    elapsedDuration: scale(a.elapsedDuration, 0.001),
    distance: scale(a.distance, 0.01),
    elevationGain: scale(a.elevationGain, 0.01),
    elevationLoss: scale(a.elevationLoss, 0.01),
    minElevation: scale(a.minElevation, 0.01),
    maxElevation: scale(a.maxElevation, 0.01),
    averageSpeed: scale(a.avgSpeed, 10),
    maxSpeed: scale(a.maxSpeed, 10),
    avgGradeAdjustedSpeed: scale(a.avgGradeAdjustedSpeed, 10),
    averageHR: a.avgHr,
    maxHR: a.maxHr,
    minHR: a.minHr,
    avgPower: a.avgPower,
    maxPower: a.maxPower,
    normPower: a.normPower,
    trainingStressScore: a.trainingStressScore,
    intensityFactor: a.intensityFactor,
    activityTrainingLoad: a.activityTrainingLoad,
    aerobicTrainingEffect: a.aerobicTrainingEffect,
    anaerobicTrainingEffect: a.anaerobicTrainingEffect,
    calories: a.calories,
    bmrCalories: a.bmrCalories,
    waterEstimated: a.waterEstimated,
    vO2MaxValue: a.vO2MaxValue,
    lactateThresholdBpm: a.lactateThresholdBpm,
    averageRunningCadenceInStepsPerMinute: a.avgDoubleCadence,
    averageBikingCadenceInRevPerMinute: a.avgBikeCadence,
    averageSwimCadenceInStrokesPerMinute: a.avgSwimCadence,
    avgVerticalOscillation: a.avgVerticalOscillation,
    avgGroundContactTime: a.avgGroundContactTime,
    avgGroundContactBalance: a.avgGroundContactBalance,
    avgStrideLength: a.avgStrideLength,
    avgVerticalRatio: a.avgVerticalRatio,
    avgStrokes: a.avgStrokes,
    averageSwolf: a.avgSwolf,
    strokes: a.strokes,
    activeLengths: a.activeLengths,
    poolLength: a.poolLength,
    unitOfPoolLength: a.poolLength !== undefined ? { unitKey: 'meter' } : undefined,
    startLatitude: a.startLatitude,
    startLongitude: a.startLongitude,
    steps: a.steps,
    lapCount: a.lapCount,
    directWorkoutRpe: rpe !== null && rpe > 0 ? rpe : undefined,
    directWorkoutFeel: a.workoutFeel,
    parentId: a.parentId ?? undefined,
    isParent: a.parent === true ? true : undefined,
    ...zones('hrTimeInZone_'),
    ...zones('powerTimeInZone_'),
    importedFromExport: true,
  }
  for (const k of Object.keys(summary)) if (summary[k] === undefined || summary[k] === null) delete summary[k]
  return summary
}

/* ───────────────────────── wellness ───────────────────────── */

/** What `normalizeGarminDay` reads (server/services/garmin/normalize.ts). */
export type ExportDayRaw = { summary?: Obj | null; sleep?: Obj | null }

function bbStat(list: unknown, type: string): number | null {
  if (!Array.isArray(list)) return null
  const hit = list.find((s) => obj(s).bodyBatteryStatType === type)
  return hit ? num(obj(hit).statsValue) : null
}

/** One UDSFile record → the daily-summary shape of the Personal API. */
export function exportUdsToSummary(u: Obj): Obj {
  const stress = (Array.isArray(obj(u.allDayStress).aggregatorList) ? (obj(u.allDayStress).aggregatorList as unknown[]) : [])
    .map(obj)
    .find((s) => s.type === 'TOTAL')
  const total = num(stress?.totalDuration)
  const resp = obj(u.respiration)
  const bb = obj(u.bodyBattery)
  const list = bb.bodyBatteryStatList
  const out: Obj = {
    heartRate: { restingValue: u.restingHeartRate, minValue: u.minHeartRate, maxValue: u.maxHeartRate },
    bodyBattery: {
      maxValue: bbStat(list, 'HIGHEST'),
      minValue: bbStat(list, 'LOWEST'),
      latestValue: bbStat(list, 'ENDOFDAY') ?? bbStat(list, 'MOSTRECENT'),
      chargedValue: bb.chargedValue,
      drainedValue: bb.drainedValue,
    },
    stress: stress
      ? {
          avgLevel: stress.averageStressLevel,
          maxLevel: stress.maxStressLevel,
          highStressProportion: total ? (num(stress.highDuration) ?? 0) / total : undefined,
          restProportion: total ? (num(stress.restDuration) ?? 0) / total : undefined,
        }
      : {},
    respiration: { avgValue: resp.avgWakingRespirationValue, minValue: resp.lowestRespirationValue, maxValue: resp.highestRespirationValue },
    intensityMinutes: { moderate: u.moderateIntensityMinutes, vigorous: u.vigorousIntensityMinutes },
    movement: { steps: { value: u.totalSteps } },
  }
  return out
}

/** One sleepData record → the sleep shape of the Personal API. */
export function exportSleepToRaw(s: Obj): Obj {
  const deep = num(s.deepSleepSeconds) ?? 0
  const light = num(s.lightSleepSeconds) ?? 0
  const rem = num(s.remSleepSeconds) ?? 0
  const scores = obj(s.sleepScores)
  return {
    calendarDate: s.calendarDate,
    sleepTimeSeconds: deep + light + rem,
    deepSleepSeconds: s.deepSleepSeconds,
    lightSleepSeconds: s.lightSleepSeconds,
    remSleepSeconds: s.remSleepSeconds,
    awakeSleepSeconds: s.awakeSleepSeconds,
    awakeCount: s.awakeCount,
    avgSleepStress: s.avgSleepStress,
    averageRespirationValue: s.averageRespiration,
    sleepScores: { overall: { value: scores.overallScore } },
  }
}

/** Calendar date of an export wellness record ('2025-08-21' or a timestamp). */
export function exportRecordDate(r: Obj): string | null {
  const d = r.calendarDate
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : null
}

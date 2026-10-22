import { eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { decryptSecret } from '../../utils/crypto'
import { buildIntervalsEvent, WorkoutPushError, type IntervalsIcuEvent, type PushableSession } from '../sync/workoutPush'
import { createEvents } from '../sync/intervalsIcu'
import type { SessionTarget } from '~~/shared/schemas/plan'
import type { BikeResult, PredictionResponse, RunResult } from './types'

/**
 * Race pacing plan → intervals.icu calendar workouts (bike + run) through the
 * existing workoutPush converter (text-syntax steps → Garmin relay). Pure
 * builders are exported for tests; `pushRacePlan` does the network call and
 * is only ever invoked from the explicit, confirmed push endpoint.
 */

type Block = NonNullable<NonNullable<SessionTarget['structure']>['blocks']>[number]

const fmtPace = (secPerKm: number) => {
  const s = Math.round(secPerKm)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}/km`
}

/** Bike: merge climb/flat/descent sections to ≤ ~20 steps, % FTP targets. */
export function bikeBlocks(bike: BikeResult, ftp: number, maxSteps = 20): Block[] {
  // Re-merge the per-segment result coarsely (Garmin workouts cap at ~50 steps).
  const segs = bike.segments
  if (!segs.length || ftp <= 0) return []
  const total = segs[segs.length - 1]!.endM
  const chunk = Math.max(5000, Math.ceil(total / maxSteps / 1000) * 1000)
  const out: Block[] = []
  let i = 0
  while (i < segs.length) {
    const start = segs[i]!.startM
    let t = 0
    let pw = 0
    while (i < segs.length && segs[i]!.startM < start + chunk) {
      t += segs[i]!.timeSec
      pw += segs[i]!.powerW * segs[i]!.timeSec
      i++
    }
    const pct = Math.max(30, Math.round((pw / t / ftp) * 100))
    const km = Math.round(start / 1000)
    out.push({ kind: 'main', durationMin: t / 60, label: `Km ${km}`, target: { power: `${pct}% FTP` } })
  }
  return out
}

/** Run: chunked average pace targets (fade included), ≤ ~8 steps. */
export function runBlocks(run: RunResult): Block[] {
  const kms = run.kms
  if (!kms.length) return []
  const chunkKm = kms.length > 25 ? 6 : 3
  const out: Block[] = []
  for (let i = 0; i < kms.length; i += chunkKm) {
    const part = kms.slice(i, i + chunkKm)
    const t = part.reduce((a, k) => a + k.timeSec, 0)
    const m = part.reduce((a, k) => a + k.lengthM, 0)
    out.push({
      kind: 'main',
      durationMin: t / 60,
      label: `Km ${i + 1}`,
      target: { pace: fmtPace((t / m) * 1000) },
    })
  }
  return out
}

export function buildRacePlanEvents(
  p: Pick<PredictionResponse, 'race' | 'scenarios' | 'inputs'>,
): IntervalsIcuEvent[] {
  const likely = p.scenarios.likely
  const events: IntervalsIcuEvent[] = []
  const mk = (type: 'bike' | 'run', title: string, blocks: Block[], durSec: number): void => {
    if (!blocks.length) return
    const session: PushableSession = {
      type,
      title,
      description: null,
      durationMin: durSec / 60,
      target: { structure: { blocks } } as SessionTarget,
      scheduledDate: p.race.raceDate,
    }
    events.push(
      buildIntervalsEvent(session, {
        externalId: `triplan-race-${p.race.id}-${type}`,
        startTimeLocal: type === 'bike' ? '08:00:00' : '12:00:00',
      }),
    )
  }
  mk('bike', `${p.race.name} - bike plan`, bikeBlocks(likely.bike, p.inputs.ftpWatts), likely.bike.timeSec)
  mk('run', `${p.race.name} - run plan`, runBlocks(likely.run), likely.run.timeSec)
  return events
}

export async function pushRacePlan(userId: string, prediction: PredictionResponse): Promise<IntervalsIcuEvent[]> {
  const db = useDb()
  const config = await db.query.intervalsIcuConfig.findFirst({
    where: eq(schema.intervalsIcuConfig.userId, userId),
  })
  if (!config?.athleteId || !config.apiKeyEncrypted || !config.connected) {
    throw new WorkoutPushError('intervals.icu is not connected. Connect it in Settings → Sync first.')
  }
  const events = buildRacePlanEvents(prediction)
  if (!events.length) throw new WorkoutPushError('No bike or run plan to push for this race.')
  await createEvents(
    { athleteId: config.athleteId, apiKey: decryptSecret(config.apiKeyEncrypted) },
    events,
    { upsert: true },
  )
  return events
}

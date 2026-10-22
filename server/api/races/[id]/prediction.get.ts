import { z } from 'zod'
import { requireAuth } from '../../../utils/require-auth'
import { buildPrediction, PredictorError } from '../../../services/predictor/service'
import type { PredictionResponse, PredictorSettings } from '../../../services/predictor/types'

/**
 * Race prediction. Optional what-if overrides via query string
 * (?ftpWatts=250&cda=0.21&temperatureC=28&wetsuit=false&applyCalibration=false).
 */
const n = z.coerce.number().finite()
const bool = z.enum(['true', 'false']).transform((v) => v === 'true')
const querySchema = z
  .object({
    temperatureC: n.min(-10).max(50),
    altitudeM: n.min(-100).max(4000),
    wetsuit: bool,
    openWaterPenaltySec: n.min(0).max(20),
    cda: n.min(0.15).max(0.5),
    uprightCdaDelta: n.min(0).max(0.2),
    crr: n.min(0.002).max(0.01),
    bikeMassKg: n.min(5).max(20),
    riderMassKg: n.min(35).max(150),
    spinoutKmh: n.min(35).max(100),
    bikeIf: n.min(0.4).max(1.1),
    climbBoost: n.min(0).max(0.2),
    ftpWatts: n.min(50).max(600),
    cssSecPer100m: n.min(55).max(300),
    runThresholdSecPerKm: n.min(150).max(600),
    ctl: n.min(0).max(250),
    durabilityIndex: n.min(0.3).max(1.1),
    t1Sec: n.min(0).max(1800),
    t2Sec: n.min(0).max(1800),
    carbsPerHourBike: n.min(0).max(130),
    carbsPerHourRun: n.min(0).max(130),
    sweatRateLPerHour: n.min(0.1).max(3),
    sweatSodiumMgPerL: n.min(100).max(2000),
    applyCalibration: bool,
  })
  .partial()

export default defineEventHandler(async (event): Promise<PredictionResponse> => {
  const user = requireAuth(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid race id' })
  }
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid prediction settings', data: parsed.error.flatten() })
  }
  try {
    return await buildPrediction(user.id, id, parsed.data as PredictorSettings)
  } catch (err) {
    if (err instanceof PredictorError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})

import { z } from 'zod'

/**
 * Athlete fitness metrics. All optional — the user might know their FTP but not
 * their swim CSS. Zones are derived server-side from these inputs.
 */
export const athleteMetricsSchema = z.object({
  ftpWatts: z.number().int().min(50).max(600).optional().nullable(),
  ftpTestDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
    .optional()
    .nullable(),
  ftpTestType: z.enum(['ramp', '20min', 'mmp', 'estimate']).optional().nullable(),

  cssSecondsPer100m: z.number().int().min(60).max(240).optional().nullable(),
  cssTestDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),

  run5kSeconds: z.number().int().min(600).max(3600).optional().nullable(),
  run10kSeconds: z.number().int().min(1200).max(7200).optional().nullable(),
  thresholdPacePerKmSeconds: z.number().int().min(180).max(900).optional().nullable(),
  easyPacePerKmSeconds: z.number().int().min(240).max(1200).optional().nullable(),

  maxHr: z.number().int().min(100).max(230).optional().nullable(),

  // Optional explicit HR zone upper boundaries (bpm). When all 4 are provided
  // they override the Friel max-HR derivation entirely.
  hrZone1Bpm: z.number().int().min(50).max(220).optional().nullable(),
  hrZone2Bpm: z.number().int().min(50).max(220).optional().nullable(),
  hrZone3Bpm: z.number().int().min(50).max(220).optional().nullable(),
  hrZone4Bpm: z.number().int().min(50).max(220).optional().nullable(),
})

export type AthleteMetricsInput = z.infer<typeof athleteMetricsSchema>

import { z } from 'zod'

export const raceDistanceSchema = z.enum(['sprint', 'olympic', '70.3', 'ironman', 'custom'])

export const customDistancesSchema = z.object({
  swimKm: z.number().min(0).max(20).optional(),
  bikeKm: z.number().min(0).max(400).optional(),
  runKm: z.number().min(0).max(100).optional(),
})

export const raceInputSchema = z
  .object({
    name: z.string().min(1).max(120),
    distance: raceDistanceSchema,
    customDistances: customDistancesSchema.nullable().optional(),
    raceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
    location: z.string().max(120).optional().nullable(),
    notes: z.string().max(2000).optional().nullable(),
  })
  .refine(
    (v) =>
      v.distance !== 'custom' ||
      !!(v.customDistances && (v.customDistances.swimKm || v.customDistances.bikeKm || v.customDistances.runKm)),
    { message: 'Custom distance requires at least one of swim/bike/run.', path: ['customDistances'] },
  )

export type RaceInput = z.infer<typeof raceInputSchema>
export type RaceDistance = z.infer<typeof raceDistanceSchema>

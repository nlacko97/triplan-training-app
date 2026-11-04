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

/* ── what kind of race: triathlon, run or ride ─────────────────────────── */

export type RaceKind = 'triathlon' | 'run' | 'bike'
type Custom = { swimKm?: number; bikeKm?: number; runKm?: number } | null | undefined

/** Standard distances are triathlons; a custom race is a run or ride when it only has that one leg. */
export function raceKind(distance: string, custom?: Custom): RaceKind {
  if (distance !== 'custom') return 'triathlon'
  const swim = custom?.swimKm ?? 0
  const bike = custom?.bikeKm ?? 0
  const run = custom?.runKm ?? 0
  if (swim <= 0 && bike <= 0 && run > 0) return 'run'
  if (swim <= 0 && run <= 0 && bike > 0) return 'bike'
  return 'triathlon'
}

export const RUN_PRESETS = [
  { key: '5k', label: '5K', km: 5 },
  { key: '10k', label: '10K', km: 10 },
  { key: 'half', label: 'Half marathon', km: 21.0975 },
  { key: 'marathon', label: 'Marathon', km: 42.195 },
] as const

export const BIKE_PRESETS = [
  { key: 'tt40', label: '40 km TT', km: 40 },
  { key: 'ride100', label: '100 km', km: 100 },
  { key: 'ride160', label: '160 km', km: 160 },
  { key: 'ride200', label: '200 km', km: 200 },
] as const

const TRI_LABEL: Record<string, string> = { sprint: 'Sprint triathlon', olympic: 'Olympic triathlon', '70.3': '70.3 / Half', ironman: 'Ironman' }

const km = (v: number) => (Math.round(v * 10) / 10).toString()

/** Human label for a race's distance: "Half marathon", "160 km ride", "Olympic triathlon". */
export function raceDistanceLabel(distance: string, custom?: Custom): string {
  const kind = raceKind(distance, custom)
  if (distance !== 'custom') return TRI_LABEL[distance] ?? distance
  if (kind === 'run') {
    const k = custom!.runKm!
    const preset = RUN_PRESETS.find((p) => Math.abs(p.km - k) < 0.3)
    return preset?.label ?? `${km(k)} km run`
  }
  if (kind === 'bike') return `${km(custom!.bikeKm!)} km ride`
  const parts = [custom?.swimKm && `${km(custom.swimKm)} swim`, custom?.bikeKm && `${km(custom.bikeKm)} bike`, custom?.runKm && `${km(custom.runKm)} run`].filter(Boolean)
  return parts.length ? `Custom (${parts.join(' / ')})` : 'Custom'
}

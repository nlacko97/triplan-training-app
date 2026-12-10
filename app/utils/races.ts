import { raceDistanceLabel } from '~~/shared/schemas/race'

/**
 * Races as day markers (Calendar, Plan board, focused day). Every race the
 * athlete has goes on its day; the priority comes from the active plan when
 * the race is one of its goals.
 */
export type DayRace = {
  id: number
  name: string
  date: string
  distanceLabel: string
  location: string | null
  priority: 'A' | 'B' | 'C' | null
}

type RaceRowLike = {
  id: number
  name: string
  raceDate: string
  distance: string
  customDistances?: { swimKm?: number; bikeKm?: number; runKm?: number } | null
  location?: string | null
}
type PlanRaceLike = { raceId: number; priority: string }

export function toDayRaces(races: RaceRowLike[], planRaces: PlanRaceLike[] = []): DayRace[] {
  const prio = new Map(planRaces.map((r) => [r.raceId, r.priority]))
  return races.map((r) => {
    const p = prio.get(r.id)
    return {
      id: r.id,
      name: r.name,
      date: r.raceDate,
      distanceLabel: raceDistanceLabel(r.distance, r.customDistances ?? undefined),
      location: r.location ?? null,
      priority: p === 'A' || p === 'B' || p === 'C' ? p : null,
    }
  })
}

export function racesByDate(races: DayRace[]): Record<string, DayRace[]> {
  const out: Record<string, DayRace[]> = {}
  for (const r of races) (out[r.date] ??= []).push(r)
  return out
}

/** Finish-flag icon path (24×24, stroke). */
export const RACE_FLAG_ICON = 'M5 21V4M5 4h12l-2.5 4L17 12H5'

import { addDays, differenceInCalendarDays, parseISO } from './date'
import type { AthleteMetricsInput } from '~~/shared/schemas/metrics'
import type { AthleteProfileInput } from '~~/shared/schemas/profile'
import { deriveZones, formatPaceSeconds, type DerivedZones } from '~~/shared/schemas/zones'
import type { PlanGenerationInput } from '~~/shared/schemas/plan'
import type { Race } from '../../db/schema/plan'
import { raceDistanceLabel, raceKind } from '~~/shared/schemas/race'
import type { TrainingHistorySummary, TriSport } from './history'
import { describeReviewSignals } from '../review/signals'
import type { ReviewSignals } from '../review/types'

/**
 * Build the human-readable context block we feed the LLM. Keeping it as plain
 * Markdown (rather than a giant JSON dump) seems to produce more grounded plans
 * and is much easier to eyeball when something goes sideways.
 */

export type GenerationContext = {
  startDate: string
  endDate: string
  weeksCount: number
  races: Array<Race & { priority: 'A' | 'B' | 'C' }>
  zones: DerivedZones
  history: TrainingHistorySummary | null
  prompt: string
}

function ageFromDob(dob: string | null | undefined): number | null {
  if (!dob) return null
  const d = parseISO(dob)
  if (Number.isNaN(d.getTime())) return null
  const today = new Date()
  let age = today.getUTCFullYear() - d.getUTCFullYear()
  const m = today.getUTCMonth() - d.getUTCMonth()
  if (m < 0 || (m === 0 && today.getUTCDate() < d.getUTCDate())) age--
  return age
}

/**
 * Strip constructs from user-supplied free text that could be mistaken for
 * prompt structure by the LLM (markdown headers, injection phrases). The field
 * is also capped below the Zod max(2000) as belt-and-suspenders.
 */
function sanitizeFocusPrompt(text: string): string {
  return text
    .replace(/\n{3,}/g, '\n\n')  // collapse excessive blank lines
    .replace(/^#{1,6}\s*/gm, '') // strip markdown headers used as prompt structure
    .slice(0, 1500)
}

function describeRace(r: Race & { priority: 'A' | 'B' | 'C' }, startIso: string): string {
  const days = differenceInCalendarDays(parseISO(r.raceDate), parseISO(startIso))
  const weeks = Math.max(0, Math.round(days / 7))
  const kind = raceKind(r.distance, r.customDistances)
  const distance =
    r.distance === 'custom' && r.customDistances
      ? `${kind === 'triathlon' ? 'custom triathlon' : kind === 'run' ? 'RUN-ONLY race' : 'CYCLING-ONLY race'} (${raceDistanceLabel(r.distance, r.customDistances)}; swim ${r.customDistances.swimKm ?? 0}km / bike ${r.customDistances.bikeKm ?? 0}km / run ${r.customDistances.runKm ?? 0}km)`
      : r.distance
  return `- **${r.name}** (${r.priority}-priority) — ${distance}, ${r.raceDate} (week ${weeks + 1}, in ${days} days)${r.location ? `, ${r.location}` : ''}`
}

function describeZones(zones: DerivedZones): string {
  const out: string[] = []
  if (zones.power) {
    out.push('### Power zones (W)')
    out.push(
      zones.power
        .map(
          (z) =>
            `- ${z.name}: ${z.low}–${Number.isFinite(z.high) ? z.high : '∞'} W`,
        )
        .join('\n'),
    )
  }
  if (zones.hr) {
    out.push('### HR zones (bpm)')
    out.push(
      zones.hr
        .map(
          (z) => `- ${z.name}: ${z.low}–${Number.isFinite(z.high) ? z.high : '∞'} bpm`,
        )
        .join('\n'),
    )
  }
  if (zones.pace) {
    out.push('### Run pace zones (min/km)')
    out.push(
      zones.pace
        .map(
          (z) =>
            `- ${z.name}: ${formatPaceSeconds(z.low)}–${Number.isFinite(z.high) ? formatPaceSeconds(z.high) : '∞'}`,
        )
        .join('\n'),
    )
  }
  return out.join('\n')
}

/**
 * Render the recent-training-history brief. This is the personalisation
 * grounding — it tells the LLM what the athlete has ACTUALLY been doing, so
 * sessions are sized to demonstrated ability rather than the requested target
 * alone. Omitted entirely when there's no representative history.
 */
function describeHistory(h: TrainingHistorySummary): string {
  const sportLabel: Record<TriSport, string> = {
    swim: 'Swim',
    bike: 'Bike',
    run: 'Run',
    strength: 'Strength',
  }
  const lines: string[] = [
    `## Recent training history (last ${h.windowWeeks} weeks; recent weeks weighted higher)`,
    `- Weekly volume: avg ${h.weekly.avgHours}h, median ${h.weekly.medianHours}h, peak ${h.weekly.peakHours}h, ~${h.weekly.avgSessions} sessions/wk, consistency ${h.weekly.consistencyPct}%.`,
  ]

  const sportParts = (Object.keys(sportLabel) as TriSport[])
    .filter((s) => h.perSport[s].sessionsPerWeek > 0 || h.perSport[s].avgWeeklyHours > 0)
    .map((s) => {
      const p = h.perSport[s]
      return `${sportLabel[s]} ${p.avgWeeklyHours}h/wk (${p.sessionsPerWeek}/wk, longest ${p.longestSessionMin}m, ${p.shareOfTotalPct}%)`
    })
  if (sportParts.length) lines.push(`- Per sport: ${sportParts.join(' · ')}.`)

  if (h.intensity) {
    lines.push(
      `- Intensity mix: ${h.intensity.easyPct}% easy / ${h.intensity.moderatePct}% moderate / ${h.intensity.hardPct}% hard.`,
    )
  }

  if (h.form.currentCtl != null) {
    lines.push(
      `- Fitness (CTL): ${h.form.currentCtl} and ${h.form.ctlTrend}; last-7-day load ${h.form.last7dLoad}.`,
    )
  }

  const wellnessParts: string[] = []
  if (h.wellness.avgSleepHours != null) wellnessParts.push(`sleep ${h.wellness.avgSleepHours}h`)
  if (h.wellness.avgHrv != null) wellnessParts.push(`HRV ${h.wellness.avgHrv}`)
  if (h.wellness.avgReadiness != null) wellnessParts.push(`readiness ${h.wellness.avgReadiness}`)
  if (wellnessParts.length) lines.push(`- Wellness (14d): ${wellnessParts.join(', ')}.`)
  for (const flag of h.wellness.redFlags) lines.push(`- ⚠ ${flag}`)

  if (h.adherence.completionPct != null) {
    const skip = h.adherence.mostSkippedSport
      ? `; most-skipped discipline: ${sportLabel[h.adherence.mostSkippedSport].toLowerCase()}`
      : ''
    lines.push(`- Prior-plan adherence: completed ${h.adherence.completionPct}% of sessions${skip}.`)
  }

  if (h.recentRaces.length) {
    const races = h.recentRaces
      .slice(0, 3)
      .map((r) => `${r.sport} ${r.durationMin}m, ${r.daysBeforeToday}d ago`)
      .join('; ')
    lines.push(`- Recent races: ${races}.`)
  }

  lines.push(
    '- Use this to size sessions to demonstrated ability. Do not prescribe long sessions far beyond the longest the athlete has actually done.',
  )
  return lines.join('\n')
}

/**
 * Compose the markdown prompt fragment that describes the athlete + goals.
 * The generator combines this with task-specific instructions per pass.
 */
export function buildContext(
  input: PlanGenerationInput,
  races: Race[],
  profile: AthleteProfileInput,
  metrics: AthleteMetricsInput,
  history: TrainingHistorySummary | null,
  reviewSignals: ReviewSignals | null = null,
): GenerationContext {
  const racesWithPriority = input.races.map((r) => {
    const race = races.find((dbRow) => dbRow.id === r.raceId)
    if (!race) throw new Error(`Race ${r.raceId} not found for user`)
    return { ...race, priority: r.priority }
  })
  const sortedRaces = [...racesWithPriority].sort((a, b) => a.raceDate.localeCompare(b.raceDate))
  const lastRace = sortedRaces[sortedRaces.length - 1]!
  // Snap plan start to the Monday on or after the requested date. ISO weekday
  // alignment makes session scheduling unambiguous (week N day 1 = a Monday).
  const requestedStart = parseISO(input.startDate)
  const dow = requestedStart.getUTCDay() // 0=Sun..6=Sat
  const daysToMonday = dow === 1 ? 0 : (8 - dow) % 7 || 7
  const startDateObj = addDays(requestedStart, daysToMonday)
  const startDateIso = startDateObj.toISOString().slice(0, 10)
  const endDateObj = parseISO(lastRace.raceDate)
  const totalDays = differenceInCalendarDays(endDateObj, startDateObj)
  if (totalDays < 14) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Plan window is too short. Pick a start date at least 2 weeks before your last race.',
    })
  }
  const weeksCount = Math.max(2, Math.ceil((totalDays + 1) / 7))
  if (weeksCount > 52) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Plan window is too long. Maximum supported plan length is 52 weeks — move your start date closer to your race.',
    })
  }
  const endDate = addDays(startDateObj, weeksCount * 7 - 1).toISOString().slice(0, 10)

  const zones = deriveZones(metrics)

  const ageLine = ageFromDob(profile.dateOfBirth)
  const profileLines: string[] = []
  if (profile.gender) profileLines.push(`- Gender: ${profile.gender}`)
  if (ageLine !== null) profileLines.push(`- Age: ${ageLine}`)
  if (profile.weightKg) profileLines.push(`- Weight: ${profile.weightKg} kg`)
  if (profile.heightCm) profileLines.push(`- Height: ${profile.heightCm} cm`)
  if (profile.maxHr) profileLines.push(`- Max HR: ${profile.maxHr} bpm`)
  if (profile.sportsBackground) profileLines.push(`- Background: ${profile.sportsBackground}`)
  if (profile.identityText) profileLines.push(`- Identity: ${profile.identityText}`)
  if (profile.contextText) profileLines.push(`- Context: ${profile.contextText}`)

  const metricsLines: string[] = []
  if (metrics.ftpWatts) metricsLines.push(`- Bike FTP: ${metrics.ftpWatts} W`)
  if (metrics.cssSecondsPer100m)
    metricsLines.push(`- Swim CSS: ${formatPaceSeconds(metrics.cssSecondsPer100m)} /100m`)
  if (metrics.thresholdPacePerKmSeconds)
    metricsLines.push(`- Run threshold pace: ${formatPaceSeconds(metrics.thresholdPacePerKmSeconds)} /km`)
  if (metrics.easyPacePerKmSeconds)
    metricsLines.push(`- Run easy pace: ${formatPaceSeconds(metrics.easyPacePerKmSeconds)} /km`)
  if (metrics.run5kSeconds) {
    const m = Math.floor(metrics.run5kSeconds / 60)
    const s = metrics.run5kSeconds % 60
    metricsLines.push(`- Recent 5k: ${m}:${String(s).padStart(2, '0')}`)
  }

  const prompt = [
    '# Athlete brief',
    '',
    '## Profile',
    profileLines.length ? profileLines.join('\n') : '_no profile data captured yet_',
    '',
    '## Fitness markers',
    metricsLines.length ? metricsLines.join('\n') : '_no metrics captured yet_',
    '',
    '## Derived training zones',
    describeZones(zones) || '_no zones derivable_',
    '',
    ...(history ? [describeHistory(history), ''] : []),
    ...(describeReviewSignals(reviewSignals) ? [describeReviewSignals(reviewSignals), ''] : []),
    '## Plan window',
    `- Start: ${startDateIso} (Monday)`,
    `- End: ${endDate} (${weeksCount} weeks, runs through the final race)`,
    `- Weekly hours target: ~${input.weeklyHoursTarget}h`,
    `- Training days: ${input.availableDays.join(', ')}`,
    `- Preferred long ride: ${input.preferredLongRideDay}`,
    `- Preferred long run: ${input.preferredLongRunDay}`,
    `- Preferred rest day: ${input.preferredRestDay}`,
    `- Periodization model: ${input.periodization}`,
    '',
    '## Goal races',
    sortedRaces.map((r) => describeRace(r, input.startDate)).join('\n'),
    input.focusPrompt
      ? `\n## Athlete notes\n<user_notes>\n${sanitizeFocusPrompt(input.focusPrompt.trim())}\n</user_notes>`
      : '',
  ].join('\n')

  return {
    startDate: startDateIso,
    endDate,
    weeksCount,
    races: sortedRaces,
    zones,
    history,
    prompt,
  }
}

/**
 * Pure rules for notifications v2 (docs/plans/notifications-v2.md): quiet
 * hours, the daily push cap, and the wording of each push-only nudge. No DB,
 * no clock reads; tested in tests/unit/notification-rules.test.ts.
 */

/** Nothing pushes between 22:00 and 06:30 athlete-local. */
export const QUIET_START_MIN = 22 * 60
export const QUIET_END_MIN = 6 * 60 + 30
/** Push-only nudges per local day (the morning brief and emails don't count). */
export const DAILY_PUSH_CAP = 3

/** Minutes since local midnight. */
export function localMinutesOf(at: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at)
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0)
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0)
  return h * 60 + m
}

export function inQuietHours(localMinutes: number): boolean {
  return localMinutes >= QUIET_START_MIN || localMinutes < QUIET_END_MIN
}

export type PushText = { title: string; body: string }

const SPORT_DONE: Record<string, string> = {
  swim: 'Swim done',
  bike: 'Ride done',
  run: 'Run done',
  strength: 'Strength done',
  ski: 'Ski day done',
}

/** "Ride done: 2h26 · 62 km · NP 159 W" + the ask. */
export function feelPushText(sport: string | null, numbers: string | null, title: string | null): PushText {
  const head = SPORT_DONE[sport ?? ''] ?? 'Session done'
  // The numbers line can carry load and HR; the first three parts are enough on a lock screen.
  const short = numbers ? numbers.split(' · ').slice(0, 3).join(' · ') : null
  return {
    title: short ? `${head}: ${short}` : title ? `${head}: ${title}` : head,
    body: 'How did it feel? Tap to rate it. Your coach reads the RPE and your note.',
  }
}

export type ThresholdMetric = 'ftp' | 'css' | 'run_threshold_pace' | 'lthr'

const METRIC_SHORT: Record<ThresholdMetric, string> = {
  ftp: 'FTP',
  css: 'swim CSS',
  run_threshold_pace: 'run threshold pace',
  lthr: 'threshold HR',
}

function mmss(sec: number): string {
  const s = Math.round(sec)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function formatThresholdValue(metric: ThresholdMetric, v: number): string {
  switch (metric) {
    case 'ftp':
      return `${Math.round(v)} W`
    case 'css':
      return `${mmss(v)}/100m`
    case 'run_threshold_pace':
      return `${mmss(v)}/km`
    case 'lthr':
      return `${Math.round(v)} bpm`
  }
}

/** "Your FTP looks like 245 W" / "Was 237 W. Review it before zones and load use it." */
export function thresholdPushText(metric: ThresholdMetric, proposed: number, current: number | null): PushText {
  const name = METRIC_SHORT[metric]
  return {
    title: `Your ${name} looks like ${formatThresholdValue(metric, proposed)}`,
    body:
      current !== null
        ? `It's set to ${formatThresholdValue(metric, current)}. Review it: zones and load use the stored value until you accept.`
        : 'Nothing is stored yet. Review it so zones and load can use it.',
  }
}

export type WatchProblem = { title: string; issue: 'not_sent' | 'changed' | 'mismatch' }

/**
 * Evening check for tomorrow. One push however many sessions are affected;
 * null when everything on tomorrow's plan matches the watch.
 */
export function watchCheckText(problems: WatchProblem[]): PushText | null {
  if (!problems.length) return null
  if (problems.length === 1) {
    const p = problems[0]!
    const title =
      p.issue === 'not_sent'
        ? `Tomorrow's ${p.title} isn't on your watch`
        : p.issue === 'changed'
          ? `Tomorrow's ${p.title} changed since you sent it`
          : `Tomorrow's ${p.title} may look different on your watch`
    const body =
      p.issue === 'mismatch'
        ? 'intervals.icu read the steps differently from the plan. Open it to check before you go.'
        : p.issue === 'changed'
          ? 'Your watch still has the old version. Tap to send the new one.'
          : 'Tap to send it to Garmin now.'
    return { title, body }
  }
  return {
    title: `${problems.length} of tomorrow's sessions aren't ready on your watch`,
    body: `${problems.map((p) => p.title).join(', ')}. Tap to send them.`.slice(0, 200),
  }
}

/** Is it the evening window for the watch check (19:00–21:59 local)? */
export function watchCheckDue(localMinutes: number): boolean {
  return localMinutes >= 19 * 60 && localMinutes < 22 * 60
}

/** Recovery turned after the brief: only push while there's still a day to change. */
export function readinessDropDue(localMinutes: number): boolean {
  return localMinutes < 15 * 60
}

export function readinessDropText(status: 'amber' | 'red', whyLine: string | null, proposalHeadline: string | null): PushText {
  return {
    title: status === 'red' ? 'Recovery is low today' : 'Recovery dropped since your brief',
    body: [whyLine ? whyLine.replace(/[.\s]*$/, '.') : null, proposalHeadline ? `Suggested: ${proposalHeadline.replace(/[.\s]+$/, '')}.` : null].filter(Boolean).join(' ').slice(0, 220) || 'Tap to see today’s call.',
  }
}

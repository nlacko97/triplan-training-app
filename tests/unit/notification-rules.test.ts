import { describe, expect, it } from 'vitest'
import {
  feelPushText,
  inQuietHours,
  localMinutesOf,
  readinessDropDue,
  readinessDropText,
  thresholdPushText,
  watchCheckDue,
  watchCheckText,
} from '~~/server/services/notifications/rules'
import { KINDS, PUSH_ONLY_KINDS } from '~~/server/services/notifications/send'

describe('quiet hours', () => {
  it('is quiet from 22:00 to 06:30 local', () => {
    expect(inQuietHours(21 * 60 + 59)).toBe(false)
    expect(inQuietHours(22 * 60)).toBe(true)
    expect(inQuietHours(3 * 60)).toBe(true)
    expect(inQuietHours(6 * 60 + 29)).toBe(true)
    expect(inQuietHours(6 * 60 + 30)).toBe(false)
  })

  it('reads local minutes in the athlete timezone', () => {
    // 04:30 UTC in November = 06:30 in Bucharest (UTC+2)
    expect(localMinutesOf(new Date('2026-11-09T04:30:00Z'), 'Europe/Bucharest')).toBe(6 * 60 + 30)
    expect(localMinutesOf(new Date('2026-11-09T23:15:00Z'), 'UTC')).toBe(23 * 60 + 15)
  })

  it('keeps the evening and readiness windows inside waking hours', () => {
    expect(watchCheckDue(18 * 60 + 59)).toBe(false)
    expect(watchCheckDue(19 * 60)).toBe(true)
    expect(watchCheckDue(22 * 60)).toBe(false)
    expect(readinessDropDue(14 * 60 + 59)).toBe(true)
    expect(readinessDropDue(15 * 60)).toBe(false)
  })
})

describe('kinds', () => {
  it('the new kinds are push-only and the brief ignores quiet hours', () => {
    expect(PUSH_ONLY_KINDS.sort()).toEqual(['feel_prompt', 'readiness_drop', 'threshold_change', 'watch_check'])
    expect(KINDS.morning_brief.ignoreQuiet).toBe(true)
    expect(KINDS.sunday_replan.channel).toBe('email')
  })
})

describe('nudge texts', () => {
  it('feel prompt leads with the sport and the first numbers', () => {
    const t = feelPushText('bike', '2h26 · 62.1 km · 25.5 km/h · NP 159 W · HR 131 · load 120', 'Zone 2 ride')
    expect(t.title).toBe('Ride done: 2h26 · 62.1 km · 25.5 km/h')
    expect(t.body).toMatch(/How did it feel/)
    expect(feelPushText(null, null, 'Hike').title).toBe('Session done: Hike')
  })

  it('thresholds show proposed and stored values in their units', () => {
    expect(thresholdPushText('ftp', 244.6, 237).title).toBe('Your FTP looks like 245 W')
    expect(thresholdPushText('ftp', 245, 237).body).toMatch(/set to 237 W/)
    expect(thresholdPushText('css', 112, 113).title).toBe('Your swim CSS looks like 1:52/100m')
    expect(thresholdPushText('run_threshold_pace', 270, null).body).toMatch(/Nothing is stored/)
  })

  it('watch check: nothing, one session, several', () => {
    expect(watchCheckText([])).toBeNull()
    expect(watchCheckText([{ title: '6×800', issue: 'not_sent' }])!.title).toBe("Tomorrow's 6×800 isn't on your watch")
    expect(watchCheckText([{ title: 'Long ride', issue: 'changed' }])!.body).toMatch(/old version/)
    const many = watchCheckText([
      { title: 'Swim', issue: 'not_sent' },
      { title: 'Track', issue: 'changed' },
    ])!
    expect(many.title).toBe("2 of tomorrow's sessions aren't ready on your watch")
    expect(many.body).toBe('Swim, Track. Tap to send them.')
  })

  it('readiness drop joins the why line and the proposal once', () => {
    const t = readinessDropText('amber', 'HRV −14% vs baseline · sleep 5.9 h', 'Swap the VO2 ride for an easy spin.')
    expect(t.title).toBe('Recovery dropped since your brief')
    expect(t.body).toBe('HRV −14% vs baseline · sleep 5.9 h. Suggested: Swap the VO2 ride for an easy spin.')
    expect(readinessDropText('red', null, null).body).toMatch(/Tap/)
  })
})

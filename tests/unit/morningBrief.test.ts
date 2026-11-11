import { describe, it, expect } from 'vitest'
import { bestWindow, summarizeWeather, tempRange, type DayWeather, type HourWeather } from '../../server/services/morningBrief/weather'
import { buildMorningBrief, isOutdoor, pickWatch, sessionLine, type BriefInput, type BriefSession } from '../../server/services/morningBrief/build'
import { parseForecast } from '../../server/services/morningBrief/openMeteo'
import { briefDue } from '../../server/services/morningBrief/run'
import { mailTransport } from '../../server/utils/mailer'

function day(over: (h: number) => Partial<HourWeather> = () => ({}), sunrise = 7, sunset = 17): DayWeather {
  const hours: HourWeather[] = []
  for (let h = 0; h < 24; h++) {
    hours.push({ hour: h, tempC: 12, feelsC: 12, precipProb: 0, precipMm: 0, code: 1, windKmh: 8, gustKmh: 15, ...over(h) })
  }
  return { hours, sunrise, sunset }
}

const ride: BriefSession = {
  title: 'Long ride',
  type: 'bike',
  durationMin: 180,
  description: 'Z2, fuel 80 g/h',
  target: 'Z2 · 180–200 W',
  intensity: 'easy',
  done: false,
}

function input(over: Partial<BriefInput> = {}): BriefInput {
  return {
    date: '2026-11-08',
    firstName: 'Laszlo',
    baseUrl: 'https://app.example',
    nowHour: 6,
    readiness: {
      status: 'green',
      whyLine: 'HRV +10% vs 60-day baseline',
      sleepHours: 7.2,
      hrvDeltaPct: 10,
      rhrDeltaPct: -4,
      tsb: -12,
      staleSince: null,
      proposal: null,
      worstSignal: null,
    },
    hasPlan: true,
    sessions: [ride],
    weather: { place: 'Cluj-Napoca', day: day() },
    race: null,
    pending: { weekDraft: false, debriefTitle: null },
    ...over,
  }
}

describe('weather', () => {
  it('formats ranges without a dash next to a minus sign', () => {
    expect(tempRange(8, 14)).toBe('8–14°C')
    expect(tempRange(-3, 8)).toBe('−3 to 8°C')
    expect(tempRange(4, 4)).toBe('4°C')
  })

  it('picks the dry window and never one that has passed', () => {
    const wet = day((h) => (h < 12 ? { precipProb: 90, precipMm: 2, code: 63 } : {}))
    expect(bestWindow(wet, 180)).toMatchObject({ from: 12, to: 15 })
    // Dry all day: the earliest daylight start wins, but not before "now".
    expect(bestWindow(day(), 60, 9)).toMatchObject({ from: 9, to: 10 })
    expect(bestWindow(day(), 60, 0)).toMatchObject({ from: 7 })
  })

  it('avoids the heat of the day', () => {
    const hot = day((h) => ({ tempC: h >= 11 && h <= 16 ? 33 : 22, feelsC: h >= 11 && h <= 16 ? 35 : 22 }), 6, 21)
    const w = bestWindow(hot, 120)!
    expect(w.to <= 11 || w.from > 16).toBe(true)
  })

  it('flags ice only for outdoor work, and storms always', () => {
    const cold = day((h) => ({ tempC: h < 10 ? -3 : 6, feelsC: h < 10 ? -6 : 4 }))
    expect(summarizeWeather(cold, null).flags).toEqual([])
    // A 3 h ride can start after the thaw, so its window has no ice.
    expect(summarizeWeather(cold, 180).flags.map((f) => f.kind)).not.toContain('ice')
    const allCold = day(() => ({ tempC: -1, feelsC: -4 }))
    expect(summarizeWeather(allCold, 60).flags[0]!.kind).toBe('ice')
    const storm = day((h) => (h === 15 ? { code: 95, precipProb: 80 } : {}))
    expect(summarizeWeather(storm, null).flags[0]).toMatchObject({ kind: 'storm' })
  })

  it('says when it rains all day and suggests going indoors', () => {
    const s = summarizeWeather(day(() => ({ precipProb: 90, precipMm: 1.5, code: 63 })), 90)
    expect(s.line).toContain('rain most of the day')
    expect(s.flags.map((f) => f.kind)).toContain('rain')
  })

  it('warns about lights when the session does not fit before sunset', () => {
    const s = summarizeWeather(day(), 240, 14)
    expect(s.flags.map((f) => f.kind)).toContain('dark')
  })

  it('parses only the requested local date from Open-Meteo', () => {
    const json = {
      hourly: {
        time: ['2026-11-08T23:00', '2026-11-09T00:00', '2026-11-09T01:00'],
        temperature_2m: [1, 2, 3],
        apparent_temperature: [0, 1, 2],
        precipitation_probability: [0, 10, 20],
        precipitation: [0, 0, 0.2],
        weather_code: [1, 2, 61],
        wind_speed_10m: [5, 6, 7],
        wind_gusts_10m: [10, 11, 12],
      },
      daily: { sunrise: ['2026-11-09T07:15'], sunset: ['2026-11-09T16:51'] },
    }
    const d = parseForecast(json, '2026-11-09')
    expect(d.hours.map((h) => h.hour)).toEqual([0, 1])
    expect(d.hours[1]).toMatchObject({ tempC: 3, code: 61, gustKmh: 12 })
    expect(d.sunrise).toBeCloseTo(7.25)
  })
})

describe('morning brief', () => {
  it('treats pool swims, trainer rides and done sessions as indoor', () => {
    expect(isOutdoor(ride)).toBe(true)
    expect(isOutdoor({ ...ride, type: 'swim' })).toBe(false)
    expect(isOutdoor({ ...ride, title: 'MyWhoosh sweet spot' })).toBe(false)
    expect(isOutdoor({ ...ride, done: true })).toBe(false)
  })

  it('does not repeat a duration the title already has', () => {
    expect(sessionLine({ ...ride, title: 'Long ride 3h' })).toBe('Long ride 3h')
    expect(sessionLine(ride)).toBe('Long ride · 3h')
  })

  it('builds subject, window and links', () => {
    const b = buildMorningBrief(input())
    expect(b.subject).toBe('Good to go: Long ride · 3h')
    expect(b.weather?.window).toMatchObject({ from: 7, to: 10 })
    expect(b.text).toContain('Best window: 07:00–10:00')
    expect(b.html).toContain('https://app.example/coach?prompt=')
    expect(b.watch.kind).toBe('none')
  })

  it('escapes athlete text in the HTML', () => {
    const b = buildMorningBrief(input({ sessions: [{ ...ride, title: '<b>Track</b> & hills' }] }))
    expect(b.html).toContain('&lt;b&gt;Track&lt;/b&gt; &amp; hills')
    expect(b.html).not.toContain('<b>Track</b>')
  })

  it('ranks the watch line: adjustment > weather > stale > signal > debrief > draft > race', () => {
    const storm = { place: 'X', day: day((h) => (h >= 7 && h < 17 ? { code: 95, precipProb: 90, precipMm: 3 } : {})) }
    const base = input()
    const adjust = { ...base.readiness!, proposal: { headline: 'Z2, same 60′', summary: 'HRV is down.' } }
    const w = (i: BriefInput) => {
      const b = buildMorningBrief(i)
      return pickWatch(i, b.weather, true).kind
    }
    expect(w(input({ readiness: adjust, weather: storm }))).toBe('adjust')
    expect(w(input({ weather: storm }))).toBe('weather')
    expect(w(input({ readiness: { ...base.readiness!, staleSince: '2026-10-22' } }))).toBe('stale')
    expect(w(input({ readiness: { ...base.readiness!, status: 'amber', worstSignal: 'RPE 9 yesterday' } }))).toBe('signal')
    expect(w(input({ pending: { weekDraft: true, debriefTitle: 'Track' } }))).toBe('debrief')
    expect(w(input({ pending: { weekDraft: true, debriefTitle: null } }))).toBe('draft')
    expect(w(input({ race: { name: 'IM Vitoria', daysOut: 9 } }))).toBe('race')
    expect(w(input({ race: { name: 'IM Vitoria', daysOut: 245 } }))).toBe('none')
  })

  it('handles rest days and no plan', () => {
    expect(buildMorningBrief(input({ sessions: [] })).subject).toBe('Rest day · good to go')
    expect(buildMorningBrief(input({ hasPlan: false, sessions: [] })).text).toContain('No plan yet')
    expect(buildMorningBrief(input({ readiness: null, weather: null })).subject).toBe('Long ride · 3h')
  })

  it('shows the why line only on amber and red days', () => {
    expect(buildMorningBrief(input()).text).not.toContain('HRV +10% vs 60-day baseline\n')
    const amber = buildMorningBrief(input({ readiness: { ...input().readiness!, status: 'amber', whyLine: 'RPE 9 yesterday' } }))
    expect(amber.text).toContain('RPE 9 yesterday')
  })
})

describe('briefDue', () => {
  it('waits for sleep inside the two hours before the chosen time', () => {
    expect(briefDue(4, 7, true)).toEqual({ due: false, reason: 'too_early' })
    expect(briefDue(5, 7, false)).toEqual({ due: false, reason: 'waiting_for_sleep' })
    expect(briefDue(5, 7, true)).toEqual({ due: true, reason: 'sleep_synced' })
    expect(briefDue(7, 7, false)).toEqual({ due: true, reason: 'latest_hour' })
    expect(briefDue(9, 7, false)).toEqual({ due: true, reason: 'latest_hour' })
    expect(briefDue(10, 7, false)).toEqual({ due: false, reason: 'too_late' })
  })

  it('never goes before 05:00, even for a 5 or 6 o’clock pick', () => {
    expect(briefDue(4, 6, true).due).toBe(false)
    expect(briefDue(5, 5, false).due).toBe(true)
  })
})

describe('mailTransport', () => {
  it('prefers the local SMTP inbox over Resend', () => {
    expect(mailTransport({ SMTP_URL: 'smtp://localhost:1025', RESEND_API_KEY: 're_x' })).toBe('smtp')
    expect(mailTransport({ RESEND_API_KEY: 're_x' })).toBe('resend')
    expect(mailTransport({})).toBe('log')
  })
})

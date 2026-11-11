import { describe, expect, it } from 'vitest'
import { buildFixture, note, TODAY } from './fixtures/coachTools'
import { COACH_TOOLS, runTool, toolsOfKind } from '../../server/services/coachTools/registry'
import { approxTokens } from '../../server/services/coachTools/format'
import { extractStreams, looksStructured, structureHint } from '../../server/services/coachTools/streams'
import { collapseMainSets } from '../../server/services/coachTools/swimSets'
import { repPattern } from '../../server/services/coachTools/tools/similar'
import { zoneLine } from '../../server/services/coachTools/tools/thresholds'
import { resolveWindow } from '../../server/services/coachTools/inputs'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

async function call(name: string, args: unknown, fx = buildFixture()): Promise<Any> {
  const res = await runTool(name, args, fx.ctx)
  if (!res.ok) throw new Error(res.error)
  return res.output
}

describe('registry + runTool', () => {
  it('has unique, provider-safe tool names and descriptions', () => {
    const names = COACH_TOOLS.map((t) => t.name)
    expect(new Set(names).size).toBe(names.length)
    for (const t of COACH_TOOLS) {
      expect(t.name).toMatch(/^[a-z_]{3,64}$/)
      expect(t.description.length).toBeGreaterThan(60)
    }
    expect(toolsOfKind('propose').map((t) => t.name)).toEqual(['propose_note', 'propose_threshold_update', 'propose_week', 'propose_plan_changes'])
  })

  it('returns readable errors for bad arguments and unknown tools', async () => {
    const fx = buildFixture()
    const bad = await runTool('get_activities', { from: '22/10/2026' }, fx.ctx)
    expect(bad.ok).toBe(false)
    expect(!bad.ok && bad.error).toMatch(/Invalid arguments for get_activities/)
    const unknown = await runTool('drop_table', {}, fx.ctx)
    expect(!unknown.ok && unknown.error).toMatch(/Unknown tool/)
    const missing = await runTool('get_activity_detail', { id: 'i999' }, fx.ctx)
    expect(!missing.ok && missing.error).toMatch(/No activity i999/)
  })

  it('keeps every read tool under ~2k tokens on fixture data', async () => {
    const fx = buildFixture()
    const args: Record<string, unknown> = {
      get_activity_detail: { id: 'i100' },
      get_swim_sets: { ids: ['i103'] },
      get_activity_segments: { id: 'i101', ranges: [{ fromMin: 5, toMin: 10 }] },
      find_similar_sessions: { id: 'i100' },
      get_activities: { days: 60 },
      get_wellness_trend: { days: 90 },
      get_planned_workout: { date: '2026-10-24' },
      check_workout: { sport: 'run', text: '5x\n- 1km 4:40/km Pace\n- 2m Z1 HR', minutes: 60 },
    }
    for (const t of toolsOfKind('read')) {
      const out = await call(t.name, args[t.name] ?? {}, fx)
      expect(approxTokens(out), t.name).toBeLessThan(2000)
    }
  })
})

describe('get_activities', () => {
  it('defaults to 14 days, totals by sport, and never shows pool HR', async () => {
    const out = await call('get_activities', {})
    expect(out.window).toEqual({ from: '2026-10-09', to: TODAY, days: 14 })
    expect(out.totals.run.n).toBe(3)
    const swimRow = out.rows.find((r: Any[]) => r[2] === 'swim')
    expect(swimRow[out.cols.indexOf('hr')]).toBeNull()
    expect(swimRow[out.cols.indexOf('structure')]).toBe('8x 100m')
  })

  it('hides auto-lap summaries but keeps real structure', async () => {
    const out = await call('get_activities', {})
    const col = out.cols.indexOf('structure')
    expect(out.rows.find((r: Any[]) => r[1] === 'i100')[col]).toBeNull()
    expect(out.rows.find((r: Any[]) => r[1] === 'i101')[col]).toMatch(/6x 4m59s/)
  })

  it('filters by sport', async () => {
    const out = await call('get_activities', { sport: 'bike', days: 30 })
    expect(out.rows.map((r: Any[]) => r[1])).toEqual(['i102'])
  })
})

describe('get_activity_detail', () => {
  it('reports reliable decoupling on a steady run', async () => {
    const out = await call('get_activity_detail', { id: 'i100' })
    const d = out.streams.decoupling
    expect(d.reliable).toBe(true)
    expect(d.pct).toBeGreaterThan(0)
    expect(d.pct).toBeLessThan(5)
    expect(out.streams.splits.cols).toEqual(['n', 'km', 'pace', 'hr', 'cad', 'elev'])
    expect(out.streams.splits.rows[0][2]).toBe('6:25')
    expect(out.streams.zones.hr[0]).toMatchObject({ z: 'Z1' })
    expect(out.structured).toBe(false)
  })

  it('marks decoupling unreliable for interval sessions and stop-heavy runs', async () => {
    const tempo = await call('get_activity_detail', { id: 'i101' })
    expect(tempo.streams.decoupling.reliable).toBe(false)
    expect(tempo.streams.decoupling.why).toContain('structured/interval session')
    const stops = await call('get_activity_detail', { id: 'i105' })
    expect(stops.streams.stoppedPct).toBeGreaterThanOrEqual(10)
    expect(stops.streams.decoupling.why.join(' ')).toMatch(/stopped/)
  })

  it('warns on raw barometric altitude and adds a power curve for rides', async () => {
    const out = await call('get_activity_detail', { id: 'i102' })
    expect(out.streams.elevation.source).toBe('altitude')
    expect(out.streams.elevation.warning).toMatch(/do not grade-adjust/)
    expect(out.streams.powerCurve['20m']).toBe(215)
    expect(out.streams.powerCurve.ftpEst20m).toBe(204)
    expect(out.summary.power.vi).toBe(1.05)
    expect(out.streams.zones.power).toBeDefined()
  })

  it('skips HR and streams for swims and points at get_swim_sets', async () => {
    const fx = buildFixture()
    const out = await call('get_activity_detail', { id: 'i103' }, fx)
    expect(out.summary.hr).toBeUndefined()
    expect(out.streams).toBeUndefined()
    expect(out.hints[0]).toMatch(/get_swim_sets/)
    expect(fx.calls).not.toContain('streams:i103')
  })

  it('can skip the stream fetch', async () => {
    const fx = buildFixture()
    const out = await call('get_activity_detail', { id: 'i100', streams: false }, fx)
    expect(out.streams).toBeUndefined()
    expect(fx.calls).toEqual([])
  })
})

describe('stream helpers', () => {
  it('treats auto-laps as unstructured and work/recovery groups as structured', () => {
    expect(looksStructured('Cluj-Napoca Running', ['8x 6m30s 127bpm', '1x 8m3s 126bpm'])).toBe(false)
    expect(looksStructured('Morning Run', ['4x 6m13s 130bpm', '6x 4m59s 141bpm'])).toBe(true)
    expect(looksStructured('Thursday Tempo', null)).toBe(true)
    expect(structureHint('swim', 'Pool', ['29x 100m 137bpm'])).toEqual(['29x 100m'])
  })

  it('prefers fixed_altitude and forward-fills altitude gaps', () => {
    const f = extractStreams([
      { type: 'time', data: [0, 1, 2, 3, 4, 5] },
      { type: 'heartrate', data: [100, 101, 102, 103, 104, 105] },
      { type: 'altitude', data: [5, 5, 5, 5, 5, 5] },
      { type: 'fixed_altitude', data: [300, null, 302, 303, null, 305] },
    ])!
    expect(f.altitudeSource).toBe('fixed_altitude')
    expect(f.altitude).toEqual([300, 300, 302, 303, 303, 305])
  })

  it('extracts rep patterns', () => {
    expect(repPattern(['5x 1km 160bpm'])).toBe('5x1km')
    expect(repPattern(['1x 20m 200w'])).toBeNull()
  })
})

describe('get_activity_segments', () => {
  it('measures max HR inside the windows asked for, apart from the session max', async () => {
    const out = await call('get_activity_segments', {
      id: 'i101',
      ranges: [{ label: 'fast', fromMin: 5, toMin: 10 }, { label: 'easy', fromMin: 0, toMin: 5 }],
    })
    expect(out.segments[0]).toMatchObject({ label: 'fast', maxHr: 150 })
    expect(out.segments[1]).toMatchObject({ label: 'easy', maxHr: 132 })
    expect(out.aggregate.maxHr).toBe(150)
    expect(out.session.maxHr).toBe(150)
  })

  it('refuses swims and tells the model where to go', async () => {
    const res = await runTool('get_activity_segments', { id: 'i103', selection: 'laps' }, buildFixture().ctx)
    expect(!res.ok && res.error).toMatch(/get_swim_sets/)
  })

  it('says so when there are no laps to pick work reps from', async () => {
    const res = await runTool('get_activity_segments', { id: 'i101' }, buildFixture().ctx)
    expect(!res.ok && res.error).toMatch(/No laps/)
  })
})

describe('get_swim_sets', () => {
  it('splits reps on wall rests with 100 m splits, strokes and CSS context', async () => {
    const out = await call('get_swim_sets', { ids: ['i103'] })
    expect(out.css.pace).toBe('1:53/100m')
    const s = out.swims[0]
    expect(s.restDetection).toBe('distance stream')
    expect(s.totalM).toBe(800)
    // 8×100 collapses into one block with thirds.
    const block = s.reps[0]
    expect(block.set).toBe('8×100')
    expect(block.paces[0]).toBe('1:54')
    expect(block.rests[0]).toBeGreaterThanOrEqual(14)
    expect(block.thirds).toHaveLength(3)
    expect(block.thirds[2].strokesPerLength).toBeGreaterThan(block.thirds[0].strokesPerLength)
    expect(JSON.stringify(out)).not.toMatch(/bpm|"hr"/)
  })

  it('reports non-swims and missing ids instead of failing', async () => {
    const out = await call('get_swim_sets', { ids: ['i100', 'i404'] })
    expect(out.swims[0].error).toMatch(/no per-length data/)
    expect(out.swims[1].error).toMatch(/not found/)
  })

  it('keeps short sets as individual reps and flags drill mode', () => {
    const reps = collapseMainSets([
      { distM: 200, time: '4:00', pace: '2:00', restSec: 20, mode: 'drill' },
      { distM: 100, time: '1:50', pace: '1:50', restSec: 15, mode: 'swim' },
    ])
    expect(reps).toHaveLength(2)
  })
})

describe('get_wellness_trend', () => {
  it('compares the 7-day mean to the 60-day baseline and flags low HRV', async () => {
    const out = await call('get_wellness_trend', {})
    expect(out.readiness.hrv.status).toBe('below')
    expect(out.readiness.restingHr.status).toBe('above')
    expect(out.readiness.stale).toBeUndefined()
    expect(out.granularity).toBe('daily')
    expect(out.rows).toHaveLength(14)
    expect(out.garminLatest.hrvStatus).toBe('UNBALANCED')
  })

  it('says when today has not synced and fills HRV gaps from Garmin', async () => {
    const out = await call('get_wellness_trend', {}, buildFixture({ wellnessUpTo: '2026-10-20' }))
    expect(out.readiness.stale).toMatch(/2 day/)
    // Every 5th intervals HRV is null; Garmin's 75 fills it.
    const hrvCol = out.cols.indexOf('hrv')
    expect(out.rows.every((r: Any[]) => r[hrvCol] !== null)).toBe(true)
  })

  it('switches to weekly rows for long windows', async () => {
    const out = await call('get_wellness_trend', { days: 60 })
    expect(out.granularity).toBe('weekly')
    expect(out.rows[0][0]).toMatch(/^wk /)
  })
})

describe('get_fitness', () => {
  it('returns form band, acute:chronic ratio and weekly rows', async () => {
    const out = await call('get_fitness', { weeks: 4 })
    expect(out.current.band).toBe('fresh')
    expect(out.acuteChronic.flag).toMatch(/^usual \(0\.8-1\.3\)$/)
    expect(out.acuteChronic.ratio).toBeCloseTo(out.current.atl / out.current.ctl, 1)
    expect(out.acuteChronic.weekPace).toBe(Math.round(out.current.atl * 7))
    expect(out.weekly.rows).toHaveLength(4)
    expect(out.weekly.rows[3][0]).toBe('2026-10-19')
    expect(out.races[0].daysToGo).toBe(262)
  })
})

describe('get_week_plan', () => {
  it('puts planned sessions, notebook week plans and done sessions side by side', async () => {
    const out = await call('get_week_plan', { week_of: '2026-10-21' })
    expect(out.week.from).toBe('2026-10-19')
    expect(out.plan.name).toBe('Block B')
    expect(out.notebookPlans.map((n: Any) => n.title)).toEqual(['Week of 2026-10-19'])
    const mon = out.days.rows[0]
    expect(mon[2]).toMatch(/run 60' Easy run/)
    expect(mon[3]).toMatch(/\[i100\]/)
    expect(out.days.rows[5][2]).toMatch(/\(moved\)/)
    expect(out.days.rows[6][4]).toBe('future')
  })
})

describe('get_thresholds', () => {
  it('formats zones and pending suggestions', async () => {
    const out = await call('get_thresholds', {})
    expect(out.hr.zones).toBe('Z1 <138 · Z2 138-153 · Z3 153-160 · Z4 160-172 · Z5 ≥172')
    expect(out.run.paceZones).toMatch(/^Z1 >6:09 · Z2 5:26-6:09/)
    expect(out.swim.aerobicBand).toBe('2:01/100m–2:08/100m')
    expect(out.pendingSuggestions[0]).toMatchObject({ metric: 'ftp', current: '237 W', proposed: '250 W' })
    expect(out.notebook).toEqual(['#1 2026-09-29 CSS test 2026-09-29: 1:53/100m'])
  })

  it('zoneLine handles open-ended bands', () => {
    expect(zoneLine([{ name: 'Z1 x', low: 0, high: 100 }, { name: 'Z2 y', low: 100, high: Infinity }], 'power')).toBe('Z1 <100 · Z2 ≥100')
  })
})

describe('find_similar_sessions', () => {
  it('ranks the same kind of run first and reports deltas', async () => {
    const out = await call('find_similar_sessions', { id: 'i100' })
    expect(out.matches[0].id).toBe('i104')
    expect(out.matches[0].vsTarget.hr).toBe(10)
    expect(out.matches.every((m: Any) => m.id !== 'i102')).toBe(true)
  })
})

describe('get_notes', () => {
  it('lists active, unexpired notes with clipped bodies', async () => {
    const out = await call('get_notes', {})
    expect(out.notes.map((n: Any) => n.id)).toEqual([1, 2, 4])
    expect(out.hiddenExpired).toBe(1)
    expect(out.notes[0].body.length).toBeLessThanOrEqual(200)
  })

  it('reads notes in full by id', async () => {
    const out = await call('get_notes', { ids: [1, 99] })
    expect(out.notes[0].body).toHaveLength(900)
    expect(out.missing).toEqual([99])
  })
})

describe('proposal tools write nothing and return proposals', () => {
  it('propose_note validates the note it replaces', async () => {
    const ok = await call('propose_note', { kind: 'injury', title: 'Knee settled', body: 'Pain-free', replaces_note_id: 4 })
    expect(ok.status).toBe('pending_confirmation')
    expect(ok.proposal).toMatchObject({ type: 'note', kind: 'injury', replacesNoteId: 4 })
    const fx = buildFixture({ notes: [note(4, 'injury', 'Old', '', null, null, 'archived')] })
    const res = await runTool('propose_note', { kind: 'injury', title: 'x', body: '', replaces_note_id: 4 }, fx.ctx)
    expect(res.ok).toBe(false)
  })

  it('propose_threshold_update shows the current value and flags small changes', async () => {
    const out = await call('propose_threshold_update', { metric: 'css', value: 112, evidence: '25x100 at 1:53.9 on short rest' })
    expect(out.current).toBe('1:53/100m')
    expect(out.proposed).toBe('1:52/100m')
    expect(out.flags[0]).toMatch(/small change/)
    const bad = await runTool('propose_threshold_update', { metric: 'ftp', value: 1200, evidence: 'a sprint on a downhill' }, buildFixture().ctx)
    expect(!bad.ok && bad.error).toMatch(/plausible range/)
  })

  it('propose_week flags consecutive hard days and rejects dates outside the week', async () => {
    const sessions = [
      { date: '2026-10-27', type: 'run', title: 'Track 5x1 km', durationMin: 70, intensity: 'hard' },
      { date: '2026-10-28', type: 'bike', title: 'FTP test', durationMin: 60, intensity: 'hard' },
      { date: '2026-10-29', type: 'swim', title: 'Aerobic swim', durationMin: 60, intensity: 'easy' },
    ]
    const out = await call('propose_week', { week_of: '2026-10-29', sessions, rationale: 'tests week' })
    expect(out.proposal.weekOf).toBe('2026-10-26')
    expect(out.summary.hardDays).toBe(2)
    expect(out.issues.map((i: Any) => i.message).join(' ')).toMatch(/consecutive days/)
    const res = await runTool(
      'propose_week',
      { week_of: '2026-10-29', sessions: [{ ...sessions[0], date: '2026-11-03' }], rationale: 'x' },
      buildFixture().ctx,
    )
    expect(!res.ok && res.error).toMatch(/outside 2026-10-26..2026-11-01/)
  })
})

describe('resolveWindow', () => {
  it('caps the window and defaults to today', () => {
    expect(resolveWindow({}, TODAY, 7, 30)).toEqual({ from: '2026-10-16', to: TODAY, days: 7 })
    expect(resolveWindow({ from: '2025-01-01' }, TODAY, 7, 30).from).toBe('2026-09-23')
  })
})

describe('structured workout tools', () => {
  const easyRide = {
    warmup: [],
    main: [{ kind: 'step', cue: null, seconds: 3600, metres: null, target: { unit: 'pct_ftp', low: 60, high: 70 }, cadence_rpm: null, ramp: false, max_effort: false, lap_button: false, rest: false }],
    cooldown: [],
  }
  const hardRide = { ...easyRide, main: [{ ...easyRide.main[0], target: { unit: 'pct_ftp', low: 95, high: 100 } }] }

  function withDrafts() {
    const fx = buildFixture()
    const saved: Any[] = []
    const drafts = {
      async weekContext(date: string) {
        if (date < '2026-10-19') return { error: 'outside' }
        return {
          planId: 9,
          weekNumber: 2,
          weekOf: '2026-10-26',
          targetMinutes: 240,
          fixed: [],
          existing: [{ sessionKey: 'tue_pm_bike', date: '2026-10-27', type: 'bike', title: 'Easy ride', durationMin: 60, workoutText: '- 1h 60-70%' }],
        }
      },
      async save(d: Any) {
        saved.push(d)
        return { id: 77 }
      },
    }
    return { fx: { ...fx, ctx: { ...fx.ctx, drafts } }, saved }
  }

  it('check_workout reads existing text back as a spec and reports what it fixed', async () => {
    const out = await call('check_workout', { sport: 'run', text: '5x\n- 1km 4:40/km Pace\n- 2m Z1 HR', minutes: 60 })
    expect(out.spec.main[0].kind).toBe('repeat')
    expect(out.text).toContain('5x')
    expect(out.fixes.join()).toMatch(/warmup/)
  })

  it('check_workout returns problems for the model to fix', async () => {
    const out = await call('check_workout', { sport: 'run', workout: easyRide })
    expect(out.ok).toBe(false)
    expect(out.problems.join()).toMatch(/% FTP targets don't work for a run/)
  })

  it('get_planned_workout gives the session key and an editable spec', async () => {
    const out = await call('get_planned_workout', { date: '2026-10-24' })
    expect(out.sessions[0].key).toBe('sat_track')
    expect(out.sessions[0].spec.main[0]).toMatchObject({ kind: 'repeat', reps: 5 })
  })

  it('draft_week saves a checked draft and reports week-level problems', async () => {
    const { fx, saved } = withDrafts()
    const out = await call(
      'draft_week',
      {
        week_of: '2026-10-28',
        rationale: 'test',
        sessions: [
          { date: '2026-10-27', slot: 'pm', type: 'bike', title: 'Threshold', description: null, minutes: 60, intent: 'hard', workout: hardRide },
          { date: '2026-10-28', slot: 'pm', type: 'bike', title: 'Threshold 2', description: null, minutes: 60, intent: 'hard', workout: hardRide },
        ],
      },
      fx,
    )
    expect(out).toMatchObject({ status: 'saved_as_draft', draft_id: 77, week: 2 })
    expect(out.problems.join()).toMatch(/consecutive days.*outline asks for 216–264/)
    expect(saved[0].summary.kind).toBe('week')
    expect(saved[0].sessions).toHaveLength(2)
  })

  it('draft_session_edit keeps the session key and checks against the rest of the week', async () => {
    const { fx, saved } = withDrafts()
    const bad = await runTool('draft_session_edit', { key: 'nope', date: '2026-10-27', reason: 'x', session: { slot: 'pm', type: 'bike', title: 'x', description: null, minutes: 60, intent: 'easy', workout: easyRide } }, fx.ctx)
    expect(bad.ok).toBe(false)
    const out = await call(
      'draft_session_edit',
      { key: 'tue_pm_bike', date: '2026-10-28', reason: 'moved', session: { slot: 'pm', type: 'bike', title: 'Easy ride (Wed)', description: null, minutes: 60, intent: 'easy', workout: easyRide } },
      fx,
    )
    expect(out.status).toBe('saved_as_draft')
    expect(saved[0].summary.kind).toBe('edit')
    expect(saved[0].sessions[0]).toMatchObject({ sessionKey: 'tue_pm_bike', replacesKey: 'tue_pm_bike', date: '2026-10-28' })
  })

  it('accepts the compacted spec from get_planned_workout straight back', async () => {
    const planned = await call('get_planned_workout', { date: '2026-10-24' })
    const out = await call('check_workout', { sport: 'run', workout: planned.sessions[0].spec })
    expect(out.text).toContain('5x\n- 1km 4:40/km Pace')
  })
})

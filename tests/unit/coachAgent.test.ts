import { describe, expect, it } from 'vitest'
import type { ResponseCreateParamsStreaming, ResponseStreamEvent } from 'openai/resources/responses/responses'
import { buildFixture, TODAY } from './fixtures/coachTools'
import { runCoachAgent, isReasoningModel, type StreamResponses } from '../../server/services/coachAgent/agent'
import { historyTurns, HISTORY_MAX_CHARS, titleFrom } from '../../server/services/coachAgent/turn'
import { buildCardRows } from '../../server/services/coachAgent/cards'
import { buildAthleteContext } from '../../server/services/coachAgent/prompt'
import { aiCostUsd, addUsage, priceKey } from '../../server/utils/ai-pricing'
import { toCoachAction } from '../../server/services/coachTools/tools/planChanges'
import { runTool } from '../../server/services/coachTools/registry'
import { vsSimilarLine } from '../../server/services/debrief/build'
import { parseSseBlock } from '../../app/composables/useCoach'
import { collectEvidence, extractClaims, unsupportedClaims } from '../../server/services/coachAgent/verify'
import type { PlanSlice } from '../../server/services/coach/types'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

/* ─── A scripted Responses API: each call returns the next round's events ─── */

type Round = { text?: string; calls?: { name: string; args: unknown }[]; usage?: { in: number; cached?: number; out: number } }

function fakeStream(rounds: Round[]) {
  const seen: ResponseCreateParamsStreaming[] = []
  const stream: StreamResponses = async (params) => {
    seen.push(structuredClone(params))
    const r = rounds[seen.length - 1] ?? { text: 'fallback' }
    const output: Any[] = [{ type: 'reasoning', id: `rs_${seen.length}`, summary: [], encrypted_content: 'enc' }]
    for (const [i, c] of (r.calls ?? []).entries()) {
      output.push({ type: 'function_call', id: `fc_${i}`, call_id: `call_${seen.length}_${i}`, name: c.name, arguments: JSON.stringify(c.args) })
    }
    if (r.text) output.push({ type: 'message', id: 'msg', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: r.text, annotations: [] }] })
    const u = r.usage ?? { in: 1000, cached: 0, out: 100 }
    const events: Any[] = []
    if (r.text) for (const part of r.text.match(/.{1,5}/g) ?? []) events.push({ type: 'response.output_text.delta', delta: part })
    events.push({
      type: 'response.completed',
      response: {
        output,
        usage: {
          input_tokens: u.in,
          output_tokens: u.out,
          total_tokens: u.in + u.out,
          input_tokens_details: { cached_tokens: u.cached ?? 0 },
          output_tokens_details: { reasoning_tokens: 10 },
        },
      },
    })
    return (async function* () {
      for (const e of events) yield e as ResponseStreamEvent
    })()
  }
  return { stream, seen }
}

const base = () => {
  const fx = buildFixture()
  return { data: fx.data, model: 'gpt-5.4-mini', context: '# ctx', history: [], message: 'How did my run go?' }
}

describe('runCoachAgent', () => {
  it('runs tool calls in parallel, feeds outputs back and streams the final text', async () => {
    const { stream, seen } = fakeStream([
      { calls: [{ name: 'get_activity_detail', args: { id: 'i100', streams: false } }, { name: 'get_notes', args: {} }] },
      { text: 'Your easy run was steady: **6:27/km** at HR 127.', usage: { in: 3000, cached: 2000, out: 300 } },
    ])
    const deltas: string[] = []
    const tools: string[] = []
    const r = await runCoachAgent({
      ...base(),
      stream,
      onEvent: (e) => (e.type === 'text' ? deltas.push(e.delta) : e.type === 'tool' ? tools.push(e.label) : null),
    })
    expect(r.text).toBe('Your easy run was steady: **6:27/km** at HR 127.')
    expect(deltas.join('')).toBe(r.text)
    expect(tools).toEqual(['Analysing the session', 'Reading the notebook'])
    expect(r.toolCalls.map((t) => [t.name, t.ok])).toEqual([
      ['get_activity_detail', true],
      ['get_notes', true],
    ])
    expect(r.rounds).toBe(2)
    expect(r.usage).toMatchObject({ promptTokens: 4000, cachedTokens: 2000, completionTokens: 400 })
    // gpt-5.4-mini: 2000 uncached × 0.75 + 2000 cached × 0.075 + 400 out × 4.5, per 1M.
    expect(r.costUsd).toBeCloseTo((2000 * 0.75 + 2000 * 0.075 + 400 * 4.5) / 1e6, 9)

    // Round 2 input: developer context, user message, reasoning (kept with its
    // encrypted content), both calls without server ids, both outputs.
    const input = seen[1]!.input as Any[]
    expect(input[0]).toEqual({ role: 'developer', content: '# ctx' })
    expect(input.find((i) => i.type === 'reasoning')).toMatchObject({ id: 'rs_1', encrypted_content: 'enc' })
    const calls = input.filter((i) => i.type === 'function_call')
    expect(calls).toHaveLength(2)
    expect(calls[0].id).toBeUndefined()
    const outs = input.filter((i) => i.type === 'function_call_output')
    expect(outs.map((o) => o.call_id)).toEqual(['call_1_0', 'call_1_1'])
    expect(JSON.parse(outs[0].output).id).toBe('i100')
    expect(seen[0]).toMatchObject({ store: false, stream: true, include: ['reasoning.encrypted_content'], tool_choice: 'auto' })
  })

  it('turns tool errors into readable outputs instead of failing the turn', async () => {
    const { stream, seen } = fakeStream([{ calls: [{ name: 'get_activity_detail', args: { id: 'nope!' } }] }, { text: 'ok' }])
    const r = await runCoachAgent({ ...base(), stream })
    expect(r.toolCalls[0]!.ok).toBe(false)
    const out = (seen[1]!.input as Any[]).find((i) => i.type === 'function_call_output')
    expect(JSON.parse(out.output).error).toMatch(/Invalid arguments/)
  })

  it('collects proposals and never writes', async () => {
    const { stream } = fakeStream([
      { calls: [{ name: 'propose_note', args: { kind: 'injury', title: 'Left knee niggle', body: 'After track 10-03.' } }] },
      { text: 'I proposed a note.' },
    ])
    const r = await runCoachAgent({ ...base(), stream })
    expect(r.proposals).toHaveLength(1)
    expect(r.proposals[0]!.output.proposal).toMatchObject({ type: 'note', kind: 'injury', title: 'Left knee niggle' })
  })

  it('sends a draft with invented numbers back once, and streams a reset', async () => {
    const { stream, seen } = fakeStream([
      { calls: [{ name: 'get_activity_detail', args: { id: 'i100', streams: false } }] },
      { text: 'Easy run at 5:58/km, HR 151.' },
      { text: 'Easy run at 6:27/km, HR 127.' },
    ])
    const events: string[] = []
    const r = await runCoachAgent({ ...base(), stream, onEvent: (e) => events.push(e.type) })
    expect(r.text).toBe('Easy run at 6:27/km, HR 127.')
    expect(r.verification).toEqual({ flagged: ['5:58/km', 'HR 151'], retried: true, remaining: [] })
    expect(events).toContain('reset')
    const last = seen[2]!.input as Any[]
    expect(last.at(-1)).toMatchObject({ role: 'developer', content: expect.stringMatching(/Number check: "5:58\/km", "HR 151"/) })
  })

  it('refuses a repeated identical call and keeps one card per proposal', async () => {
    const week = {
      name: 'propose_week',
      args: { week_of: '2026-10-26', rationale: 'r', sessions: [{ date: '2026-10-27', type: 'run', title: 'Easy run', durationMin: 50, intensity: 'easy' }] },
    }
    const { stream, seen } = fakeStream([{ calls: [week] }, { calls: [week] }, { text: 'Proposed.' }])
    const r = await runCoachAgent({ ...base(), stream })
    expect(r.proposals).toHaveLength(1)
    expect(r.toolCalls.map((t) => t.ok)).toEqual([true, false])
    const outs = (seen[2]!.input as Any[]).filter((i) => i.type === 'function_call_output')
    expect(JSON.parse(outs[1].output).error).toMatch(/Duplicate call/)
  })

  it('forces an answer without tools after maxRounds', async () => {
    const loop = { calls: [{ name: 'get_notes', args: {} }] }
    const { stream, seen } = fakeStream([loop, loop, { text: 'done' }])
    const r = await runCoachAgent({ ...base(), stream, maxRounds: 2 })
    expect(seen.map((p) => p.tool_choice)).toEqual(['auto', 'auto', 'none'])
    expect(r.text).toBe('done')
    expect(r.rounds).toBe(3)
  })

  it('uses temperature instead of reasoning for non-reasoning models', async () => {
    const { stream, seen } = fakeStream([{ text: 'hi' }])
    await runCoachAgent({ ...base(), model: 'gpt-4.1-mini', stream })
    expect(seen[0]).toMatchObject({ temperature: 0.4 })
    expect(seen[0]).not.toHaveProperty('reasoning')
    expect(isReasoningModel('gpt-5.1-chat-latest')).toBe(false)
    expect(isReasoningModel('gpt-5-mini')).toBe(true)
    expect(isReasoningModel('gpt-6-luna')).toBe(true)
  })
})

describe('athlete context', () => {
  it('has today, thresholds, notebook, recent activities and the week', async () => {
    const fx = buildFixture()
    const ctx = await buildAthleteContext(fx.data, 'Laszlo')
    expect(ctx).toContain(`Today: Thu ${TODAY}`)
    expect(ctx).toContain('Athlete: Laszlo')
    expect(ctx).toMatch(/## Notebook \(\d+ active notes/)
    expect(ctx).toContain('i100 run "Easy run"')
    expect(ctx).toContain('## This week (get_week_plan)')
  })
})

describe('history', () => {
  const row = (id: string, role: string, content: string) => ({ id, role, content })

  it('appends card outcomes and keeps the newest turns within budget', () => {
    const big = Array.from({ length: 6 }, (_, i) => row(`b${i}`, i % 2 ? 'assistant' : 'user', 'x'.repeat(HISTORY_MAX_CHARS / 5)))
    const rows = [row('a', 'user', 'old'), ...big, row('c', 'user', 'plan my week'), row('d', 'assistant', 'Here it is')]
    const cards = [{ messageId: 'd', actionType: 'week', status: 'applied', preview: { summary: 'Week of 2026-10-26' } }]
    const turns = historyTurns(rows, cards)
    expect(turns.length).toBeLessThan(rows.length)
    expect(turns.reduce((a, t) => a + t.content.length, 0)).toBeLessThanOrEqual(HISTORY_MAX_CHARS)
    expect(turns[0]!.role).toBe('user')
    expect(turns.at(-2)!.content).toBe('plan my week')
    expect(turns.at(-1)!.content).toContain('[proposal week: Week of 2026-10-26 → accepted]')
  })

  it('never starts with an assistant message', () => {
    expect(historyTurns([row('a', 'assistant', 'hello'), row('b', 'user', 'hi')], [])[0]!.role).toBe('user')
  })

  it('titles a thread from the first message', () => {
    expect(titleFrom('  how did\n today’s swim go ')).toBe('how did today’s swim go')
    expect(titleFrom('x'.repeat(80))).toHaveLength(58)
  })
})

describe('ai pricing', () => {
  it('discounts cached input and strips dated model ids', () => {
    expect(priceKey('gpt-5-mini-2025-08-07')).toBe('gpt-5-mini')
    const usage = { promptTokens: 10_000, cachedTokens: 8000, completionTokens: 1000, totalTokens: 11_000 }
    expect(aiCostUsd('gpt-5-mini', usage)).toBeCloseTo((2000 * 0.25 + 8000 * 0.025 + 1000 * 2) / 1e6, 12)
    expect(aiCostUsd('unknown-model', usage)).toBeNull()
    expect(addUsage(null, usage)).toBe(usage)
    expect(addUsage(usage, usage)!.cachedTokens).toBe(16_000)
  })
})

const SLICE: PlanSlice = {
  planId: 9,
  startDate: '2026-10-19',
  endDate: '2026-11-15',
  weeksCount: 4,
  raceWeeks: new Set(),
  weeks: [1, 2, 3, 4].map((n) => ({
    weekNumber: n,
    phase: 'build' as const,
    targetMinutes: null,
    focus: null,
    isRaceWeek: false,
    weekStartDate: `2026-${n === 1 ? '10-19' : n === 2 ? '10-26' : n === 3 ? '11-02' : '11-09'}`,
    sessions:
      n === 1
        ? [
            {
              id: 101, sessionKey: 'mon_run', weekNumber: 1, dayOfWeek: 1, scheduledDate: '2026-10-19', type: 'run' as const,
              title: 'Easy run', description: null, durationMin: 60, target: {}, source: 'plan' as const, overridden: false, baselineDurationMin: 60,
            },
          ]
        : [],
  })),
}

describe('propose_plan_changes', () => {
  it('maps an add on a date to its plan week and ISO weekday', () => {
    const r = toCoachAction({ type: 'add_session', date: '2026-10-29', session_type: 'swim', title: 'Easy swim', duration_min: 45, reason: 'Extra aerobic swim' }, SLICE)
    expect(r.action).toMatchObject({ type: 'add_session', weekNumber: 2, dayOfWeek: 4, sessionType: 'swim', durationMin: 45 })
    expect(toCoachAction({ type: 'add_session', date: '2026-12-01', session_type: 'swim', title: 'Swim', reason: 'xx' }, SLICE).error).toMatch(/outside the plan/)
  })

  it('runs the plan policy and returns verdicts without writing', async () => {
    const fx = buildFixture()
    fx.data.getPlanSlice = async () => SLICE
    const res = await runTool(
      'propose_plan_changes',
      { actions: [{ type: 'move_session', session_id: 101, new_date: '2026-10-20', reason: 'Travel on Monday' }, { type: 'delete_session', session_id: 999, reason: 'gone' }] },
      { data: fx.data },
    )
    expect(res.ok).toBe(true)
    const out = (res as Any).output
    expect(out.proposal).toMatchObject({ type: 'plan_changes', planId: 9 })
    expect(out.results[0]).toMatchObject({ status: 'approved' })
    expect(out.results[1]).toMatchObject({ status: 'rejected' })
  })

  it('explains when there is no app plan', async () => {
    const res = await runTool('propose_plan_changes', { actions: [{ type: 'delete_session', session_id: 1, reason: 'xx' }] }, { data: buildFixture().data })
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/propose_week/) })
  })
})

describe('proposal cards', () => {
  it('stores note, week and plan proposals as pending coach_actions rows', async () => {
    const fx = buildFixture()
    fx.data.getPlanSlice = async () => SLICE
    const week = await runTool(
      'propose_week',
      {
        week_of: '2026-10-26',
        rationale: 'Build week',
        sessions: [
          { date: '2026-10-27', type: 'run', title: 'Track 5x1k', durationMin: 70, intensity: 'hard' },
          { date: '2026-10-28', type: 'bike', title: 'VO2 5x4', durationMin: 75, intensity: 'hard' },
        ],
      },
      { data: fx.data },
    )
    const plan = await runTool('propose_plan_changes', { actions: [{ type: 'move_session', session_id: 101, new_date: '2026-10-20', reason: 'Travel' }] }, { data: fx.data })
    const note = await runTool('propose_note', { kind: 'preference', title: 'Long ride on Saturday', body: '' }, { data: fx.data })
    const proposals = [week, plan, note].map((r, i) => ({ tool: String(i), output: (r as Any).output }))
    const rows = await buildCardRows(proposals, { threadId: 't', messageId: 'm', data: fx.data })
    expect(rows.map((r) => [r.actionType, r.status, r.planId])).toEqual([
      ['week', 'pending', null],
      ['move_session', 'pending', 9],
      ['note', 'pending', null],
    ])
    // Back-to-back hard days: a warning on the week card, not a block.
    expect((rows[0]!.policyEvaluation as Any).violations.join(' ')).toMatch(/consecutive|back-to-back|stack/i)
    expect(rows[0]!.riskLevel).toBe('medium')
    expect((rows[0]!.preview as Any).byDay).toHaveLength(7)
    expect((rows[2]!.preview as Any).summary).toBe('Save to notebook: Long ride on Saturday')
  })
})

describe('propose_week intensity', () => {
  it('trusts the easy label over words in the notes, and keeps the last week card', async () => {
    const fx = buildFixture()
    const args = (wedTitle: string, wedIntensity: string) => ({
      week_of: '2026-10-26',
      rationale: 'r',
      sessions: [
        { date: '2026-10-27', type: 'swim', title: 'Coach swim', durationMin: 60, intensity: 'hard' },
        { date: '2026-10-28', type: 'bike', title: wedTitle, durationMin: 110, intensity: wedIntensity, description: 'Keep the climb easy, no hard efforts.' },
      ],
    })
    const easy = (await runTool('propose_week', args('Easy ride', 'easy'), { data: fx.data })) as Any
    expect(easy.output.issues ?? []).toEqual([])
    expect(easy.output.summary.hardDays).toBe(1)
    const hard = (await runTool('propose_week', args('Threshold ride', 'hard'), { data: fx.data })) as Any
    expect(hard.output.issues.length).toBeGreaterThan(0)
    const rows = await buildCardRows(
      [{ tool: 'a', output: hard.output }, { tool: 'b', output: easy.output }],
      { threadId: 't', messageId: 'm', data: fx.data },
    )
    expect(rows).toHaveLength(1)
    expect(((rows[0]!.payload as Any).sessions[1]).title).toBe('Easy ride')
  })
})

describe('debrief vs similar', () => {
  it('reads match-minus-target deltas from the athlete point of view', () => {
    const m = (pace: number, hr: number) => ({ vsTarget: { paceSecPerKm: pace, hr } })
    expect(vsSimilarLine('run', { matches: [m(10, 3), m(6, 1), m(8, 2)] })).toBe('8 s/km faster than your last 3 similar runs, HR 2 bpm lower')
    expect(vsSimilarLine('run', { matches: [m(1, 0), m(-1, 1)] })).toBe('in line with your last 2 similar runs')
    expect(vsSimilarLine('bike', { matches: [{ vsTarget: { npW: -12 } }, { vsTarget: { npW: -8 } }] })).toBe('NP 10 W higher than your last 2 similar rides')
    expect(vsSimilarLine('run', { matches: [m(5, 1)] })).toBeNull()
  })
})

describe('number check', () => {
  it('finds paces, ranges, HR and watts', () => {
    const claims = extractClaims('Reps at 4:35/km and 4:40–4:45 /km, HR 162, 140-146 bpm, 243 W and 140–175 W, 2:06/100m. 3x8min, 3.4 W/kg.')
    expect(claims.map((c) => `${c.kind}:${c.value}`)).toEqual([
      'pace:275', 'pace:280', 'pace:285', 'pace:126', 'hr:140', 'hr:146', 'hr:162', 'watts:243', 'watts:140', 'watts:175',
    ])
  })

  it('accepts numbers present in the evidence within tolerance', () => {
    const ev = collectEvidence(['{"pace":"4:36/km","hr":162,"rows":[[1,"4:34",158]]}', 'FTP 237 W'])
    expect(unsupportedClaims('Rep 1 at 4:35/km, HR 161, FTP 237 W', ev)).toEqual([])
    expect(unsupportedClaims('Rep 1 at 4:54/km, HR 175, 260 W', ev).map((c) => c.text)).toEqual(['4:54/km', 'HR 175', '260 W'])
    // The coach's own targets and estimates are not data claims.
    expect(unsupportedClaims('Your threshold band is roughly 225–249 W (an estimate). Next time aim for 2:06/100m.', ev)).toEqual([])
  })
})

describe('SSE parsing', () => {
  it('parses event blocks', () => {
    expect(parseSseBlock('event: delta\ndata: {"text":"hi"}')).toEqual({ event: 'delta', data: { text: 'hi' } })
    expect(parseSseBlock(': keep-alive')).toBeNull()
  })
})

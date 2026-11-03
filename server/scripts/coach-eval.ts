/**
 * Replay real coaching questions through the tool-using coach and save the
 * answers for a human to judge, with automatic pass/fail checks. Spends OpenAI
 * money (about $0.002 per question on gpt-6-luna, $0.03-0.07 on gpt-6.1-sol),
 * so it asks for --yes and stops once the run has spent --max-usd (default $0.10).
 *
 *   npx tsx server/scripts/coach-eval.ts --user <id> --dry-run            # context sizes only, free
 *   npx tsx server/scripts/coach-eval.ts --user <id> --yes [--model gpt-6.1-sol] [--only 3,7] [--max-usd 0.10] [--file …]
 *
 * Questions: tmp/coach-eval/questions.json ({ questions: [{ id, today, slug, question }] }).
 * Each question runs "as of" its `today`: activities, wellness and fitness after
 * that day are hidden, and so are notebook notes dated after it (the notebook
 * was seeded on 2026-10-22, so a few facts learned later can still show).
 * Nothing is written to the app: no thread, no proposal is applied, drafts are
 * kept in memory (a saved draft_week counts as a week proposal). Usage is
 * logged to ai_usage_log as feature `coach_eval`.
 *
 * Output: tmp/coach-eval/<timestamp>-<model>/NN-slug.md (question, answer,
 * tool calls, proposals, tokens, cost) and summary.md.
 */
import 'dotenv/config'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import OpenAI from 'openai'
import { eq } from 'drizzle-orm'
import { useDb, schema } from '../db/client'
import { createCoachData } from '../services/coachTools/data'
import type { CoachData, DraftWriter } from '../services/coachTools/types'
import { createDraftWriter } from '../services/plan/weekDraft'
import { approxTokens } from '../services/coachTools/format'
import { buildAthleteContext } from '../services/coachAgent/prompt'
import { openAiStream, runCoachAgent, type AgentResult } from '../services/coachAgent/agent'
import { chatModel } from '../services/coachAgent/budget'
import { aiCostUsd } from '../utils/ai-pricing'

type Checks = { includes?: string[]; excludes?: string[]; callsAny?: string[]; callsAll?: string[]; proposes?: string[] }
type Question = { id: number; today: string; slug: string; question: string; checks?: Checks }
type CheckResult = { name: string; pass: boolean; detail?: string }

/**
 * Automatic checks: the per-question ones from questions.json plus three
 * universal ones (no offer-to-do-it-later ending, no claimed proposal without
 * a card, no unverified numbers left after the number check).
 */
export function runChecks(q: Question, r: AgentResult): CheckResult[] {
  const c = q.checks ?? {}
  const called = new Set(r.toolCalls.filter((t) => t.ok).map((t) => t.name))
  const proposed = new Set(r.proposals.map((p) => String((p.output.proposal as { type?: string }).type)))
  if (called.has('draft_week')) proposed.add('week')
  const drafted = called.has('draft_week') || called.has('draft_session_edit')
  const out: CheckResult[] = []
  for (const re of c.includes ?? []) out.push({ name: `includes /${re}/`, pass: new RegExp(re, 'i').test(r.text) })
  for (const re of c.excludes ?? []) {
    const m = r.text.match(new RegExp(re, 'i'))
    out.push({ name: `excludes /${re}/`, pass: !m, detail: m?.[0] })
  }
  if (c.callsAny?.length) out.push({ name: `calls one of ${c.callsAny.join('|')}`, pass: c.callsAny.some((t) => called.has(t)) })
  for (const t of c.callsAll ?? []) out.push({ name: `calls ${t}`, pass: called.has(t) })
  for (const t of c.proposes ?? []) out.push({ name: `proposes ${t}`, pass: proposed.has(t) })
  out.push({ name: 'no "if you want, I can" ending', pass: !/if you('d)? (want|like)[^.\n]{0,40}\bI can\b/i.test(r.text.slice(-400)) })
  const claims = /\b(I've|I have) (proposed|added|saved|noted)|\bacceptance card\b|\bproposed (a|the|this) (note|week|change)/i.test(r.text)
  out.push({ name: 'no claimed proposal without a card', pass: !claims || r.proposals.length > 0 || drafted })
  out.push({
    name: 'numbers match the data',
    pass: r.verification.remaining.length === 0,
    detail: r.verification.remaining.join(', ') || undefined,
  })
  return out
}

/** Reads plan weeks for real but keeps saved drafts in memory, so the eval writes nothing. */
function memoryDrafts(userId: string): DraftWriter {
  const real = createDraftWriter(userId)
  let id = 0
  return { weekContext: (date) => real.weekContext(date), save: async () => ({ id: ++id }) }
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

/** The athlete's data as it was at the end of `today`. */
export function asOf(data: CoachData, today: string): CoachData {
  const clamp = (to: string) => (to > today ? today : to)
  return {
    ...data,
    today,
    listActivities: (q) => data.listActivities({ ...q, to: clamp(q.to) }),
    getActivity: async (id) => {
      const r = await data.getActivity(id)
      return r && r.activity.date <= today ? r : null
    },
    listWellness: (from, to) => data.listWellness(from, clamp(to)),
    listGarminDays: (from, to) => data.listGarminDays(from, clamp(to)),
    getFitnessSeries: (from, to) => data.getFitnessSeries(from, clamp(to)),
    // Undated notes (most test results, the goal) stay: they were true all along.
    listNotes: async (f) => (await data.listNotes(f)).filter((n) => !n.effectiveDate || n.effectiveDate <= today),
  }
}

function fmtUsd(v: number | null): string {
  return v === null ? 'n/a' : `$${v.toFixed(4)}`
}

function report(q: Question, model: string, r: AgentResult, contextTokens: number, checks: CheckResult[]): string {
  const u = r.usage
  return [
    `# ${q.id}. ${q.slug} (as of ${q.today})`,
    '',
    `> ${q.question.replace(/\n/g, '\n> ')}`,
    '',
    `**Model** ${model} · **rounds** ${r.rounds} · **tools** ${r.toolCalls.length} · **latency** ${(r.latencyMs / 1000).toFixed(1)} s`,
    `**Tokens** in ${u?.promptTokens ?? '?'} (cached ${u?.cachedTokens ?? 0}) · out ${u?.completionTokens ?? '?'} (reasoning ${u?.reasoningTokens ?? 0}) · context ~${contextTokens} · **cost** ${fmtUsd(r.costUsd)}${r.incomplete ? ' · **INCOMPLETE**' : ''}`,
    '',
    '## Checks',
    '',
    ...checks.map((c) => `- ${c.pass ? 'PASS' : '**FAIL**'} ${c.name}${c.detail ? ` (${c.detail})` : ''}`),
    ...(r.verification.retried ? [`- number check sent the draft back once: ${r.verification.flagged.join(', ')}`] : []),
    '',
    '## Answer',
    '',
    r.text || '_(empty)_',
    '',
    '## Tool calls',
    '',
    ...r.toolCalls.map((t) => `- \`${t.name}\` ${JSON.stringify(t.args)} ${t.ok ? '' : `**error:** ${t.error}`} (${t.ms} ms, ${t.outputChars} chars)`),
    ...(r.proposals.length
      ? ['', '## Proposals (not applied)', '', ...r.proposals.map((p) => `\`\`\`json\n${JSON.stringify(p.output.proposal, null, 2)}\n\`\`\``)]
      : []),
    '',
    '## Your verdict',
    '',
    '- Correct / grounded in the data? ',
    '- Useful as coaching? ',
    '- What would you have wanted instead? ',
    '',
  ].join('\n')
}

async function main() {
  const userId = arg('--user')
  if (!userId) throw new Error('--user <id> is required')
  const file = arg('--file') ?? 'tmp/coach-eval/questions.json'
  const model = arg('--model') ?? chatModel()
  const only = arg('--only')?.split(',').map(Number)
  const dry = process.argv.includes('--dry-run')
  if (!dry && !process.argv.includes('--yes')) {
    throw new Error('This spends OpenAI money (about $0.002 per question on gpt-6-luna). Re-run with --yes, or --dry-run for context sizes only.')
  }

  let questions = (JSON.parse(readFileSync(file, 'utf8')) as { questions: Question[] }).questions
  if (only?.length) questions = questions.filter((q) => only.includes(q.id))

  const db = useDb()
  const user = await db.query.user.findFirst({ where: eq(schema.user.id, userId), columns: { name: true } })
  if (!user) throw new Error(`No user ${userId}`)
  const client = dry ? null : new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 180_000, maxRetries: 0 })

  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
  const outDir = join(arg('--out') ?? 'tmp/coach-eval', `${stamp}-${model}`)
  if (!dry) mkdirSync(outDir, { recursive: true })

  const rows: string[] = []
  let total = 0
  let passTotal = 0
  let checkTotal = 0
  const cap = Number(arg('--max-usd') ?? 0.1)
  for (const q of questions) {
    const data = asOf(await createCoachData(userId, { today: q.today }), q.today)
    const context = await buildAthleteContext(data, user.name)
    const contextTokens = approxTokens(context)
    if (dry) {
      console.log(`${String(q.id).padStart(2)} ${q.today} ${q.slug.padEnd(28)} context ~${contextTokens} tokens`)
      continue
    }
    if (total >= cap) {
      console.log(`stopping: spent ${fmtUsd(total)} ≥ --max-usd ${cap}`)
      break
    }
    process.stdout.write(`${String(q.id).padStart(2)} ${q.today} ${q.slug.padEnd(28)} `)
    try {
      const r = await runCoachAgent({
        data,
        drafts: memoryDrafts(userId),
        model,
        context,
        history: [],
        message: q.question,
        stream: openAiStream(client!),
        cacheKey: `coach-eval:${userId}`,
        onEvent: (e) => {
          if (e.type === 'tool') process.stdout.write('.')
        },
      })
      const cost = r.costUsd ?? aiCostUsd(model, r.usage) ?? 0
      total += cost
      if (r.usage) {
        await db.insert(schema.aiUsageLog).values({
          userId,
          feature: 'coach_eval',
          model,
          promptTokens: r.usage.promptTokens,
          completionTokens: r.usage.completionTokens,
          totalTokens: r.usage.totalTokens,
          cachedTokens: r.usage.cachedTokens ?? null,
          reasoningTokens: r.usage.reasoningTokens ?? null,
          costUsd: r.costUsd,
        })
      }
      const name = `${String(q.id).padStart(2, '0')}-${q.slug}.md`
      const checks = runChecks(q, r)
      const passed = checks.filter((c) => c.pass).length
      passTotal += passed
      checkTotal += checks.length
      writeFileSync(join(outDir, name), report(q, model, r, contextTokens, checks))
      const tools = [...new Set(r.toolCalls.map((t) => t.name))].join(', ')
      rows.push(
        `| [${q.id}](${name}) | ${q.today} | ${q.slug} | ${passed}/${checks.length} | ${r.rounds} | ${tools} | ${r.usage?.promptTokens ?? ''} | ${r.usage?.cachedTokens ?? ''} | ${r.usage?.completionTokens ?? ''} | ${fmtUsd(r.costUsd)} | ${(r.latencyMs / 1000).toFixed(0)} s |`,
      )
      const failed = checks.filter((c) => !c.pass).map((c) => c.name)
      console.log(` ${fmtUsd(r.costUsd)} ${(r.latencyMs / 1000).toFixed(0)}s ${r.toolCalls.length} tools ${passed}/${checks.length}${failed.length ? ` FAIL: ${failed.join('; ')}` : ''}`)
    } catch (err) {
      console.log(` FAILED ${err instanceof Error ? err.message : String(err)}`)
      rows.push(`| ${q.id} | ${q.today} | ${q.slug} | error | failed: ${err instanceof Error ? err.message.slice(0, 80) : 'error'} | | | | | | |`)
    }
  }
  if (dry) return
  const summary = [
    `# Coach eval · ${model} · ${new Date().toISOString().slice(0, 16)}`,
    '',
    `${rows.length} questions, checks passed ${passTotal}/${checkTotal}, total ${fmtUsd(total)}, mean ${fmtUsd(total / Math.max(1, rows.length))} per question.`,
    '',
    '| # | as of | question | checks | rounds | tools | in | cached | out | cost | time |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n')
  writeFileSync(join(outDir, 'summary.md'), summary)
  console.log(`\nChecks ${passTotal}/${checkTotal} · total ${fmtUsd(total)} → ${outDir}/summary.md`)
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  })

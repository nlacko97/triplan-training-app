/**
 * Learn claim review (knowledge-bank plan §6 step 5): a second model reads each
 * article claim by claim against the notes of the sources it cites and flags
 * anything the notes don't back. `learn-check` only proves a number appears in
 * a source; this asks whether the sentence says what the source found.
 *
 * The notes are 2–3 lines, not the paper. A flag means "the note doesn't back
 * this": either soften the sentence, or check the paper and widen the note.
 *
 *   npx tsx server/scripts/learn-claims.ts --dry-run                 # claims + token estimate, free
 *   npx tsx server/scripts/learn-claims.ts --yes [--only ctl-atl-tsb,hrv] [--section nutrition]
 *                                          [--model gpt-6-sol] [--effort medium] [--max-usd 1] [--fresh]
 *
 * Results are cached per article in tmp/learn-claims/cache.json (keyed by the
 * request), so a re-run after edits only reviews the articles that changed.
 * Report: tmp/learn-claims/<stamp>/report.md (+ results.json).
 */
import 'dotenv/config'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import OpenAI from 'openai'
import { z } from 'zod/v4'
import { readLearnFiles } from '../services/learn/disk'
import { buildLibraryInput } from '../services/learn/build'
import { extractClaims, type LearnClaim } from '../../shared/learn/claims'
import { GRADE_SCALES, gradeScaleOf, type LearnSource } from '../../shared/learn/schema'
import type { ParsedArticle } from '../../shared/learn/parse'
import { aiCostUsd, type TokenUsage } from '../utils/ai-pricing'

const PROMPT_VERSION = 2

/** zod → OpenAI strict json_schema (same as weekFill's, inlined so the script doesn't load the DB client). */
function strictJsonSchema(s: z.ZodType): Record<string, unknown> {
  const walk = (n: unknown): unknown => {
    if (Array.isArray(n)) return n.map(walk)
    if (!n || typeof n !== 'object') return n
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(n as Record<string, unknown>)) {
      if (k === '$schema') continue
      if (k === 'const') out.enum = [v]
      else out[k] = walk(v)
    }
    return out
  }
  return walk(z.toJSONSchema(s)) as Record<string, unknown>
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const has = (name: string) => process.argv.includes(name)

const model = arg('--model') ?? 'gpt-6-sol'
const effort = (arg('--effort') ?? 'medium') as 'low' | 'medium' | 'high'
const maxUsd = Number(arg('--max-usd') ?? '1')
const only = arg('--only')?.split(',').map((s) => s.trim())
const sectionFilter = arg('--section')
const dryRun = has('--dry-run')
const fresh = has('--fresh')

if (!dryRun && !has('--yes')) {
  console.error('This spends money. Pass --dry-run to see what would be reviewed, or --yes to run.')
  process.exit(2)
}

/* ───────────────────────── verdict schema ───────────────────────── */

const VERDICTS = ['supported', 'advice', 'needs_source', 'overreach', 'contradicted'] as const
type Verdict = (typeof VERDICTS)[number]

const reviewSchema = z.object({
  claims: z.array(
    z.object({
      id: z.string(),
      verdict: z.enum(VERDICTS),
      /** Empty when supported/advice. What exactly goes beyond the notes. */
      problem: z.string(),
      /** Empty when supported/advice. A rewrite of the sentence that the notes do back (same tone, same length). */
      fix: z.string(),
    }),
  ),
  grade: z.object({
    ok: z.boolean(),
    /** Empty when ok. */
    comment: z.string(),
  }),
})
type Review = z.infer<typeof reviewSchema>

const INSTRUCTIONS = `You are a sports-science fact checker reviewing a short article for triathletes.
You get the article, its claims as numbered items, and the notes the author wrote about each source
(what the source actually found). You do NOT have the papers: judge only against the notes.

For EVERY claim id, return one verdict:
- supported: the cited notes back the claim as written (wording may simplify, but must not change the finding).
- advice: practical advice, a definition, an analogy, a description of how the TriPlan app works backed by a
  "TriPlan" source, or plain arithmetic/common knowledge. Needs no source. Use this for uncited coaching tips
  unless they state a research finding or a specific number as fact.
- needs_source: an uncited factual statement (a research finding, a physiological mechanism stated as fact,
  a number) that none of the article's sources back. If a nearby citation in the same paragraph covers it,
  that counts as supported.
- overreach: cited, but stronger, more general, more causal, or more precise than the note (e.g. the note says
  "in trained cyclists" and the claim says "for everyone"; the note says "associated" and the claim says "causes";
  a single small study presented as settled; a grade higher than the evidence).
- contradicted: the note says something different or opposite.

Claims marked [grade: X] are explicitly graded on the EVIDENCE scale; judge whether that grade fits (A strong
consensus, B several controlled studies, C emerging/practice, debated).

The article's overall grade is given with its scale; say in "grade" whether it fits the sources:
- EVIDENCE scale (training, recovery, fuelling articles): how strong the science behind the advice is. A consensus /
  meta-analyses of controlled trials; B several controlled studies; C small studies, practitioner consensus; debated.
- MEASURE scale (articles that explain a number the app shows): how solid the number is as a measure, not whether
  advice works. A a direct measurement or fixed definition checked against a reference; B a well-tested model or
  estimate with known limits (e.g. impulse-response load models, critical power/speed, validated watch estimates);
  C a coaching tool, device estimate or app design choice with little independent testing; debated. App source
  notes are fine evidence for what the app computes; judge the grade on how well the number itself is validated.

For overreach / needs_source / contradicted: "problem" says in one sentence what goes beyond the notes; "fix"
rewrites the claim's prose so the notes back it, keeping the plain friendly tone, the same length or shorter,
and keeping the [@key] marks where they were. Be strict but not pedantic: simplifying for a newcomer is fine,
changing the finding is not. Otherwise leave problem and fix empty.`

/* ───────────────────────── request building ───────────────────────── */

type Job = { path: string; slug: string; title: string; article: ParsedArticle; claims: LearnClaim[]; input: string; hash: string }

function sourceBlock(keys: string[], sources: Record<string, LearnSource>): string {
  return keys
    .map((k) => {
      const s = sources[k]
      if (!s) return `[@${k}] (MISSING from _sources.yaml)`
      return `[@${k}] ${s.citation} (${s.kind}, ${s.year})\n  note: ${s.note.replace(/\s+/g, ' ').trim()}`
    })
    .join('\n')
}

function buildJob(path: string, article: ParsedArticle, sources: Record<string, LearnSource>): Job | null {
  const fm = article.frontMatter
  if (!fm) return null
  const claims: LearnClaim[] = [
    { id: 'tldr', section: 'TL;DR', text: fm.tldr, prose: fm.tldr, keys: [], grade: null },
    ...extractClaims(article),
  ]
  const keys = [...new Set([...fm.sources, ...article.citations])]
  const input = [
    `ARTICLE: ${fm.title} (section ${fm.section}, overall grade ${fm.evidence} on the ${gradeScaleOf(fm) === 'explainer' ? 'MEASURE' : 'EVIDENCE'} scale = ${GRADE_SCALES[gradeScaleOf(fm)][fm.evidence].label})`,
    '',
    'FULL TEXT (for context):',
    article.body.trim(),
    '',
    'CLAIMS TO JUDGE:',
    ...claims.map((c) => `${c.id} [${c.section}]${c.keys.length ? '' : ' (uncited)'}: ${c.text}`),
    '',
    'SOURCE NOTES:',
    sourceBlock(keys, sources),
  ].join('\n')
  const hash = createHash('sha256').update(JSON.stringify({ PROMPT_VERSION, model, effort, INSTRUCTIONS, input })).digest('hex').slice(0, 16)
  return { path, slug: fm.slug, title: fm.title, article, claims, input, hash }
}

/* ───────────────────────── run ───────────────────────── */

const lib = buildLibraryInput(readLearnFiles())
const jobs = lib.articles
  .filter(({ article }) => !only || (article.frontMatter && only.includes(article.frontMatter.slug)))
  .filter(({ path }) => !sectionFilter || path.startsWith(`${sectionFilter}/`))
  .map(({ path, article }) => buildJob(path, article, lib.sources))
  .filter((j): j is Job => j !== null)

const OUT = 'tmp/learn-claims'
mkdirSync(OUT, { recursive: true })
const cachePath = join(OUT, 'cache.json')
type CacheEntry = { hash: string; review: Review; costUsd: number | null; at: string }
const cache: Record<string, CacheEntry> = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, 'utf8')) : {}

const approxTokens = (s: string) => Math.ceil(s.length / 4)
const todo = jobs.filter((j) => fresh || cache[j.slug]?.hash !== j.hash)

if (dryRun) {
  let inTok = 0
  for (const j of jobs) {
    const t = approxTokens(INSTRUCTIONS + j.input)
    inTok += todo.includes(j) ? t : 0
    console.log(`  ${j.path}  ${j.claims.length} claims (${j.claims.filter((c) => !c.keys.length).length} uncited)  ~${t} tok  ${todo.includes(j) ? 'to review' : 'cached'}`)
  }
  const est = aiCostUsd(model, { promptTokens: inTok, completionTokens: todo.length * 3500, totalTokens: inTok + todo.length * 3500 })
  console.log(`\n${todo.length}/${jobs.length} articles to review on ${model}: ~${inTok} input tokens, est. $${est?.toFixed(3) ?? '?'} (output guessed at 3.5k/article incl. reasoning)`)
  process.exit(0)
}

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 300_000, maxRetries: 2 })
let spent = 0
let stopped = false

async function review(j: Job): Promise<CacheEntry | null> {
  let problem = ''
  let cost = 0
  for (let attempt = 0; attempt < 2; attempt++) {
    const resp = await client.responses.create({
      model,
      instructions: INSTRUCTIONS,
      input: j.input + problem,
      store: false,
      reasoning: { effort },
      max_output_tokens: 20_000,
      text: { format: { type: 'json_schema', name: 'claim_review', strict: true, schema: strictJsonSchema(reviewSchema) } },
    })
    const u = resp.usage
    const usage: TokenUsage | null = u
      ? { promptTokens: u.input_tokens, completionTokens: u.output_tokens, totalTokens: u.total_tokens, cachedTokens: u.input_tokens_details?.cached_tokens, reasoningTokens: u.output_tokens_details?.reasoning_tokens }
      : null
    cost += aiCostUsd(model, usage) ?? 0
    spent += aiCostUsd(model, usage) ?? 0
    const parsed = reviewSchema.safeParse(JSON.parse(resp.output_text || '{}'))
    if (!parsed.success) {
      problem = '\n\nYour previous answer did not match the schema. Answer again.'
      continue
    }
    const got = new Set(parsed.data.claims.map((c) => c.id))
    const missing = j.claims.filter((c) => !got.has(c.id)).map((c) => c.id)
    if (missing.length && attempt === 0) {
      problem = `\n\nYour previous answer skipped these claim ids: ${missing.join(', ')}. Return a verdict for every id.`
      continue
    }
    return { hash: j.hash, review: parsed.data, costUsd: Math.round(cost * 1e6) / 1e6, at: new Date().toISOString() }
  }
  return null
}

console.log(`Reviewing ${todo.length}/${jobs.length} articles on ${model} (${effort}); ${jobs.length - todo.length} cached. Cap $${maxUsd}.`)
const queue = [...todo]
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let j = queue.shift(); j; j = queue.shift()) {
      if (spent >= maxUsd) {
        stopped = true
        return
      }
      try {
        const res = await review(j)
        if (res) {
          cache[j.slug] = res
          writeFileSync(cachePath, JSON.stringify(cache, null, 2))
          const flagged = res.review.claims.filter((c) => !['supported', 'advice'].includes(c.verdict)).length
          console.log(`  ${j.path}: ${flagged} flagged of ${j.claims.length}  $${res.costUsd?.toFixed(4)}`)
        } else console.log(`  ${j.path}: FAILED (bad output twice)`)
      } catch (e) {
        console.log(`  ${j.path}: ERROR ${(e as Error).message}`)
      }
    }
  }),
)

/* ───────────────────────── report ───────────────────────── */

const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')
const dir = join(OUT, stamp)
mkdirSync(dir, { recursive: true })
const ORDER: Verdict[] = ['contradicted', 'overreach', 'needs_source']
const counts: Record<Verdict, number> = { supported: 0, advice: 0, needs_source: 0, overreach: 0, contradicted: 0 }
const lines: string[] = []
const summary: string[] = []
const results: unknown[] = []

for (const j of jobs) {
  const entry = cache[j.slug]
  if (!entry || entry.hash !== j.hash) {
    summary.push(`| ${j.path} | not reviewed | | | |`)
    continue
  }
  const byId = new Map(j.claims.map((c) => [c.id, c]))
  const flagged = entry.review.claims
    .filter((c) => ORDER.includes(c.verdict))
    .sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict))
  for (const c of entry.review.claims) counts[c.verdict]++
  const n = (v: Verdict) => entry.review.claims.filter((c) => c.verdict === v).length
  summary.push(`| ${j.path} | ${j.claims.length} | ${n('contradicted')} | ${n('overreach')} | ${n('needs_source')} |${entry.review.grade.ok ? '' : ' grade?'}`)
  results.push({ path: j.path, slug: j.slug, review: entry.review, claims: j.claims })
  if (!flagged.length && entry.review.grade.ok) continue
  lines.push(`## ${j.title} (\`content/learn/${j.path}\`)`, '')
  if (!entry.review.grade.ok) lines.push(`**Grade ${j.article.frontMatter!.evidence}:** ${entry.review.grade.comment}`, '')
  for (const f of flagged) {
    const c = byId.get(f.id)
    lines.push(`- **${f.verdict}** · ${f.id}${c ? ` · ${c.keys.map((k) => `@${k}`).join(' ') || 'uncited'}` : ''}`)
    lines.push(`  - Says: ${c?.prose ?? '(unknown id)'}`)
    lines.push(`  - Problem: ${f.problem}`)
    lines.push(`  - Fix: ${f.fix}`)
  }
  lines.push('')
}

const report = [
  `# Learn claim review · ${model} (${effort}) · ${new Date().toISOString().slice(0, 16)}`,
  '',
  `Spent this run $${spent.toFixed(4)}${stopped ? ` (stopped at the $${maxUsd} cap)` : ''}. Verdicts: ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' · ')}.`,
  '',
  'Judged against the source notes, not the papers: for each flag, soften the sentence or check the paper and widen the note.',
  '',
  '| article | claims | contradicted | overreach | needs source |',
  '|---|---|---|---|---|',
  ...summary,
  '',
  ...lines,
].join('\n')
writeFileSync(join(dir, 'report.md'), report)
writeFileSync(join(dir, 'results.json'), JSON.stringify(results, null, 2))
console.log(`\nSpent $${spent.toFixed(4)}. ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' · ')}\nReport: ${join(dir, 'report.md')}`)

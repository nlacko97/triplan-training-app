import { z } from 'zod'

/**
 * Learn (knowledge bank): article front-matter, sources and the shapes the API
 * sends to the client. Pure — imported by the server, the client, the check
 * script and the unit tests. Plan: docs/plans/knowledge-bank.md.
 */

export const LEARN_SECTIONS = [
  { id: 'start-here', title: 'Start here', blurb: 'Triathlon 101: how training works, zones, a normal week.' },
  { id: 'your-data', title: 'Your data explained', blurb: 'One article per number the app shows you.' },
  { id: 'methodology', title: 'Training methodology', blurb: 'Intensity, periodization, long sessions, testing.' },
  { id: 'recovery', title: 'Recovery and health', blurb: 'Sleep, HRV, illness, energy availability.' },
  { id: 'nutrition', title: 'Nutrition and fuelling', blurb: 'Daily carbs, fuelling on the go, hydration.' },
  { id: 'racing', title: 'Racing', blurb: 'Pacing, race-day fuel, taper, open water.' },
  { id: 'mind', title: 'The mental side', blurb: 'Perceived effort, self-talk, nerves, motivation.' },
  { id: 'gear', title: 'Gear', blurb: 'Power meters, HR straps, watch settings, bike fit.' },
  { id: 'myths', title: 'Myths and debates', blurb: 'Lactic acid, fat-burning zones, cramps and salt.' },
] as const

export type LearnSectionId = (typeof LEARN_SECTIONS)[number]['id']
const SECTION_IDS = LEARN_SECTIONS.map((s) => s.id) as [LearnSectionId, ...LearnSectionId[]]

/**
 * The "Start here" path (plan §7 onboarding: training stress, zones, load,
 * CTL, HRV). An article joins it with `startHere: n` in its front-matter;
 * unwritten steps show as "coming soon".
 */
export const START_HERE_PATH = [
  { n: 1, slug: 'how-training-works', title: 'How training works: stress + recovery = adaptation' },
  { n: 2, slug: 'intensity-zones', title: 'The intensity zones, explained once' },
  { n: 3, slug: 'training-load', title: 'Training load: three models, one number' },
  { n: 4, slug: 'ctl-atl-tsb', title: 'Fitness, fatigue and form' },
  { n: 5, slug: 'hrv', title: 'HRV: why the trend beats one morning' },
] as const

/** Measured reader actions (learn_events): opening a metric explainer, reading an article. */
export const LEARN_EVENT_KINDS = ['term_open', 'article_view'] as const
export type LearnEventKind = (typeof LEARN_EVENT_KINDS)[number]

/** reviewer value for health/nutrition articles awaiting a qualified reviewer (plan §6 step 6). */
export const PENDING_REVIEW = 'pending expert review'

/**
 * Who should review a pending article (front-matter `reviewBy`), and how the
 * page names them. Pending articles also say why in `reviewWhy`: what in the
 * article a professional needs to check (doses, red flags, clinical cut-offs,
 * mental-health advice), so readers know which parts to hold lightly.
 */
export const REVIEWER_ROLES = {
  'sports-dietitian': 'a sports dietitian',
  'sports-physician': 'a sports physician',
  'sport-psychologist': 'a sport psychologist',
  physiotherapist: 'a physiotherapist',
  'exercise-physiologist': 'an exercise physiologist',
} as const
export type ReviewerRole = keyof typeof REVIEWER_ROLES
const ROLE_IDS = Object.keys(REVIEWER_ROLES) as [ReviewerRole, ...ReviewerRole[]]

/** Sections whose articles make health or nutrition claims: they must carry a ::medical-note. */
export const HEALTH_SECTIONS: readonly LearnSectionId[] = ['recovery', 'nutrition']

export const EVIDENCE_GRADES = {
  A: { label: 'A · Strong', short: 'Strong', means: 'Experts agree and the effect is consistent.', basis: 'Consensus statements, position stands, meta-analyses of controlled trials.' },
  B: { label: 'B · Good', short: 'Good', means: 'Several controlled studies point the same way, with some gaps.', basis: 'Systematic reviews, multiple RCTs, well-validated models.' },
  C: { label: 'C · Emerging', short: 'Emerging', means: 'Promising, mechanistic or coach wisdom with little direct trial evidence.', basis: 'Small studies, practitioner consensus, case series.' },
  debated: { label: 'Debated', short: 'Debated', means: 'Credible experts disagree, or popular belief outruns the data.', basis: 'Conflicting studies, critiques.' },
} as const

export type EvidenceGrade = keyof typeof EVIDENCE_GRADES
const GRADES = Object.keys(EVIDENCE_GRADES) as [EvidenceGrade, ...EvidenceGrade[]]

/**
 * Metric explainers ("Your data explained") describe a number, not an
 * intervention, so their overall grade answers a different question: how solid
 * is this number as a measure? Same keys and badge colours, other words.
 * Claim-level `[grade: …]` marks inside an explainer still use EVIDENCE_GRADES,
 * because they grade a research claim.
 */
export const EXPLAINER_GRADES = {
  A: { label: 'A · Direct', short: 'Direct', means: 'A direct measurement or a fixed definition, checked against lab or criterion measures.', basis: 'Validation studies against a reference measure; standard definitions.' },
  B: { label: 'B · Validated model', short: 'Validated', means: 'A well-tested model or estimate: useful, with known limits.', basis: 'Validation studies, long-standing models (impulse-response, critical power).' },
  C: { label: 'C · Rule of thumb', short: 'Rule of thumb', means: 'A coaching tool, device estimate or TriPlan design choice with little independent testing.', basis: 'App code, device documentation, practitioner books, single studies.' },
  debated: { label: 'Debated', short: 'Debated', means: 'Experts disagree about what the number means or whether to use it.', basis: 'Conflicting studies, critiques.' },
} as const satisfies Record<EvidenceGrade, { label: string; short: string; means: string; basis: string }>

export const GRADE_SCALES = { evidence: EVIDENCE_GRADES, explainer: EXPLAINER_GRADES } as const
export type GradeScale = keyof typeof GRADE_SCALES
/** Word on the badge before the grade ("Evidence B", "Measure B"). */
export const GRADE_SCALE_NOUN: Record<GradeScale, string> = { evidence: 'Evidence', explainer: 'Measure' }

/** Sections whose articles are metric explainers by default. */
export const EXPLAINER_SECTIONS: readonly LearnSectionId[] = ['your-data']

export function gradeScaleOf(fm: { section: LearnSectionId; gradeScale?: GradeScale }): GradeScale {
  return fm.gradeScale ?? (EXPLAINER_SECTIONS.includes(fm.section) ? 'explainer' : 'evidence')
}

/** Body sections, always in this order (plan §2). */
export const BODY_SECTIONS = [
  { id: 'the-idea', title: 'The idea' },
  { id: 'what-the-science-says', title: 'What the science says' },
  { id: 'in-your-data', title: 'In your data' },
  { id: 'what-to-do-with-it', title: 'What to do with it' },
  { id: 'go-deeper', title: 'Go deeper' },
] as const

/**
 * Components an article may embed with `::name` (leaf) or `::name … ::` (with a
 * markdown body). The "your-*" ones are owner-only data blocks.
 */
export const LEARN_COMPONENTS = {
  'your-fitness': { owner: true, props: {} },
  'your-hrv': { owner: true, props: {} },
  'your-wellness': { owner: true, props: { metric: ['hrv', 'resting-hr', 'sleep', 'vo2max'] } },
  'your-records': { owner: true, props: { category: ['bike', 'run', 'swim'] } },
  'your-readiness': { owner: true, props: {} },
  'your-thresholds': { owner: true, props: { show: ['ftp', 'run', 'css', 'lthr', 'all'] } },
  'your-sessions': { owner: true, props: { kind: ['load', 'power', 'durability', 'run-form', 'swim', 'zones', 'elevation', 'moving', 'rpe', 'training-effect'] } },
  'your-long-sessions': { owner: true, props: {} },
  'medical-note': { owner: false, props: {} },
  /** Myths and debates: the claim and a one-line verdict, first thing under "The idea". */
  myth: { owner: false, props: { verdict: ['true', 'partly', 'false', 'debated'] } },
} as const satisfies Record<string, { owner: boolean; props: Record<string, readonly string[]> }>
export type LearnComponentName = keyof typeof LEARN_COMPONENTS

/** How a ::myth block's verdict reads on the page. */
export const MYTH_VERDICTS = {
  true: { label: 'True', short: 'Holds up' },
  partly: { label: 'Partly true', short: 'Half right' },
  false: { label: 'False', short: "Doesn't hold up" },
  debated: { label: 'Debated', short: 'Experts disagree' },
} as const
export type MythVerdict = keyof typeof MYTH_VERDICTS

/** Sections whose articles open with a ::myth block. */
export const MYTH_SECTIONS: readonly LearnSectionId[] = ['myths']

export const LEARN_LIMITS = {
  tldrMaxWords: 25,
  bodyMinWords: 250,
  bodyMaxWords: 700,
  wordsPerMinute: 200,
  sourceNoteMaxChars: 600,
} as const

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'kebab-case')
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const articleFrontMatterSchema = z
  .object({
    title: z.string().min(3).max(80),
    slug,
    section: z.enum(SECTION_IDS),
    tldr: z.string().min(10),
    level: z.enum(['starter', 'going-deeper']),
    evidence: z.enum(GRADES),
    /** Which scale `evidence` is on; defaults from the section (see gradeScaleOf). */
    gradeScale: z.enum(['evidence', 'explainer']).optional(),
    readMinutes: z.number().int().min(1).max(10),
    metrics: z.array(z.string()).default([]),
    related: z.array(slug).default([]),
    sources: z.array(slug).min(1),
    lastReviewed: isoDate,
    reviewer: z.string().default(''),
    /** Pending review only: which kind of expert should sign it off. */
    reviewBy: z.array(z.enum(ROLE_IDS)).optional(),
    /** Pending review only: one or two sentences on what the expert must check, shown to readers. */
    reviewWhy: z.string().min(20).max(260).optional(),
    /** Position on the "Start here" path (1 = first). */
    startHere: z.number().int().min(1).optional(),
    status: z.enum(['published', 'draft']).default('published'),
  })
  .strict()

export type ArticleFrontMatter = z.infer<typeof articleFrontMatterSchema>

export const SOURCE_KINDS = ['consensus', 'meta-analysis', 'systematic-review', 'review', 'trial', 'study', 'case-study', 'model', 'book', 'docs', 'app'] as const

export const sourceSchema = z
  .object({
    citation: z.string().min(10),
    year: z.number().int().min(1900).max(2100),
    kind: z.enum(SOURCE_KINDS),
    /** Plan §5 tier: 1 consensus, 2 reviews / key studies, 3 books, 4 docs, 0 = TriPlan's own code. */
    tier: z.number().int().min(0).max(4),
    doi: z.string().regex(/^10\.\d{4,9}\/\S+$/).optional(),
    url: z.string().url().optional(),
    isbn: z.string().optional(),
    /** kind: app — the file in this repo the article describes. */
    path: z.string().optional(),
    /** 2–3 lines: what the source actually found. Numbers in an article must appear here. */
    note: z.string().min(20),
    /** Why it's worth reading (shown under "Go deeper"). */
    why: z.string().optional(),
  })
  .strict()
  .refine((s) => s.doi || s.url || s.isbn || (s.kind === 'app' && s.path), { message: 'needs a doi, url or isbn (app sources: path)' })

export type LearnSource = z.infer<typeof sourceSchema>
export const sourcesFileSchema = z.record(slug, sourceSchema)

// ─── API shapes ──────────────────────────────────────────────────────────────

export type ApiLearnArticleCard = Pick<
  ArticleFrontMatter,
  'slug' | 'title' | 'section' | 'tldr' | 'level' | 'evidence' | 'readMinutes' | 'metrics' | 'startHere'
> & {
  gradeScale: GradeScale
  /** reviewer is PENDING_REVIEW: health/nutrition content no qualified expert has signed off yet. */
  pendingReview: boolean
}

export type ApiLearnIndex = {
  sections: Array<{ id: LearnSectionId; title: string; blurb: string; count: number }>
  articles: ApiLearnArticleCard[]
}

export type ApiLearnSegment =
  | { type: 'html'; html: string }
  | { type: 'component'; name: LearnComponentName; props: Record<string, string>; html: string | null }

export type ApiLearnSection = { id: string; title: string; segments: ApiLearnSegment[] }

export type ApiLearnSourceRef = {
  key: string
  n: number
  citation: string
  year: number
  kind: LearnSource['kind']
  tier: number
  href: string | null
  doi: string | null
  /** kind: app — repo file the article describes. */
  path: string | null
  note: string
  why: string | null
}

export type ApiLearnArticle = ApiLearnArticleCard & {
  lastReviewed: string
  reviewer: string
  reviewBy: ReviewerRole[]
  reviewWhy: string | null
  sections: ApiLearnSection[]
  sources: ApiLearnSourceRef[]
  related: ApiLearnArticleCard[]
  words: number
}

/** One reader's own progress (GET /api/learn/progress): opened articles and "Was this useful?" answers. */
export type ApiLearnProgress = { read: string[]; useful: Record<string, boolean> }

/** "Explains numbers you have": glossary keys the signed-in athlete has data for. */
export type ApiLearnMine = { metrics: string[] }

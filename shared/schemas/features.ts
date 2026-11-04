import { z } from 'zod'

/**
 * Feature wall: admin-only board of ideas we may build. Cards get upvotes and
 * comments; a comment can also be a "build on this" addition or a concern.
 * Shared by the REST endpoints, the seed script and /admin/features.
 * Mirrors server/db/schema/features.ts.
 */
export const FEATURE_STATUSES = ['idea', 'researching', 'planned', 'building', 'shipped', 'parked'] as const
export type FeatureStatus = (typeof FEATURE_STATUSES)[number]

export const FEATURE_STATUS_LABELS: Record<FeatureStatus, string> = {
  idea: 'Idea',
  researching: 'Researching',
  planned: 'Planned',
  building: 'Building',
  shipped: 'Shipped',
  parked: 'Parked',
}

export const FEATURE_CATEGORIES = ['coaching', 'social', 'insights', 'data', 'racing', 'health', 'ui', 'engagement'] as const
export type FeatureCategory = (typeof FEATURE_CATEGORIES)[number]

export const FEATURE_CATEGORY_LABELS: Record<FeatureCategory, string> = {
  coaching: 'Coaching',
  social: 'Social',
  insights: 'Insights',
  data: 'Data',
  racing: 'Racing',
  health: 'Health',
  ui: 'UI & design',
  engagement: 'Engagement',
}

export const FEATURE_EFFORTS = ['S', 'M', 'L', 'XL'] as const
export type FeatureEffort = (typeof FEATURE_EFFORTS)[number]

/** `admin`: only admins see the card. `public`: any signed-in athlete can see and vote (not wired yet). */
export const FEATURE_VISIBILITIES = ['admin', 'public'] as const
export type FeatureVisibility = (typeof FEATURE_VISIBILITIES)[number]

/** How much weight a research source deserves, shown as a coloured chip. */
export const EVIDENCE_STRENGTHS = ['strong', 'mixed', 'weak', 'commercial', 'platform'] as const
export type EvidenceStrength = (typeof EVIDENCE_STRENGTHS)[number]

export const EVIDENCE_LABELS: Record<EvidenceStrength, string> = {
  strong: 'Solid',
  mixed: 'Mixed',
  weak: 'Weak',
  commercial: 'Vendor claim',
  platform: 'Platform / API',
}

export const COMMENT_KINDS = ['comment', 'addition', 'concern'] as const
export type CommentKind = (typeof COMMENT_KINDS)[number]

export const COMMENT_KIND_LABELS: Record<CommentKind, string> = {
  comment: 'Comment',
  addition: 'Build on this',
  concern: 'Concern',
}

export type FeatureEvidence = {
  /** What the source found, in our own words. */
  finding: string
  source: string
  url?: string
  strength: EvidenceStrength
}

const evidenceSchema = z.object({
  finding: z.string().trim().min(1).max(600),
  source: z.string().trim().min(1).max(200),
  url: z.string().url().max(500).optional(),
  strength: z.enum(EVIDENCE_STRENGTHS),
})

export const featureCreateSchema = z.object({
  title: z.string().trim().min(3).max(120),
  pitch: z.string().trim().min(3).max(280),
  body: z.string().max(12000).default(''),
  category: z.enum(FEATURE_CATEGORIES).default('coaching'),
  effort: z.enum(FEATURE_EFFORTS).nullable().optional(),
  evidence: z.array(evidenceSchema).max(40).default([]),
})
export type FeatureCreateInput = z.infer<typeof featureCreateSchema>

export const featureUpdateSchema = featureCreateSchema.partial().extend({
  status: z.enum(FEATURE_STATUSES).optional(),
  visibility: z.enum(FEATURE_VISIBILITIES).optional(),
})
export type FeatureUpdateInput = z.infer<typeof featureUpdateSchema>

export const featureCommentSchema = z.object({
  kind: z.enum(COMMENT_KINDS).default('comment'),
  body: z.string().trim().min(1).max(4000),
})
export type FeatureCommentInput = z.infer<typeof featureCommentSchema>

export type ApiFeatureComment = {
  id: number
  kind: CommentKind
  body: string
  createdAt: string
  author: { id: string; name: string }
  mine: boolean
}

export type ApiFeature = {
  id: number
  slug: string
  title: string
  pitch: string
  body: string
  category: FeatureCategory
  status: FeatureStatus
  effort: FeatureEffort | null
  visibility: FeatureVisibility
  evidence: FeatureEvidence[]
  votes: number
  /** Whether the signed-in user has upvoted. */
  voted: boolean
  commentCount: number
  additionCount: number
  createdAt: string
  updatedAt: string
  author: { id: string; name: string } | null
}

export type ApiFeatureDetail = ApiFeature & { comments: ApiFeatureComment[] }

export function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'idea'
  )
}

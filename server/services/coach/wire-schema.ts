import { z } from 'zod'
import { zodResponseFormat } from 'openai/helpers/zod'
import { SESSION_BLOCK_KINDS, sessionTypeSchema } from '~~/shared/schemas/plan'

/**
 * Strict Structured Outputs ("wire") schema for the coach reply.
 *
 * Why not feed `coachAssistantReplySchema` to `zodResponseFormat` directly?
 * OpenAI strict mode requires every property to be `required` (optional must
 * be expressed as nullable), forbids `.preprocess` / `.refine` / `.default`
 * semantics, and rejects several JSON-Schema keywords (string length limits
 * etc.). The domain schema uses all of those. So this mirrors the same SHAPE
 * with only strict-safe constructs: types, enums, required + nullable,
 * `additionalProperties: false`, anyOf. Length/range limits, the "changes must
 * be non-empty" rule and the action cap are still enforced afterwards by
 * `coachAssistantReplySchema` (with the validation-retry loop in ./openai).
 *
 * Wire output → `normalizeWireReply` (drop nulls) → `coachAssistantReplySchema`.
 */

const s = () => z.string().nullable()
const n = () => z.number().nullable()

const blockTargetWire = z.object({
  zone: s(),
  rpe: n(),
  pace: s(),
  power: s(),
  heartRate: s(),
  notes: s(),
})

const stepWire = z.object({
  label: s(),
  durationMin: z.number(),
  target: blockTargetWire.nullable(),
})

const blockWire = z.object({
  kind: z.enum(SESSION_BLOCK_KINDS),
  label: s(),
  durationMin: z.number(),
  target: blockTargetWire.nullable(),
  reps: z
    .object({
      count: z.number().int(),
      steps: z.array(stepWire),
    })
    .nullable(),
})

const sessionTargetWire = z.object({
  zone: s(),
  rpe: n(),
  pacePerKm: s(),
  power: s(),
  heartRate: s(),
  distanceKm: n(),
  intervals: s(),
  notes: s(),
  structure: z.object({ blocks: z.array(blockWire) }).nullable(),
})

const moveWire = z.object({
  type: z.literal('move_session'),
  sessionId: z.number().int(),
  newDate: z.string().describe('YYYY-MM-DD'),
  reason: z.string(),
})

const updateWire = z.object({
  type: z.literal('update_session'),
  sessionId: z.number().int(),
  changes: z.object({
    type: sessionTypeSchema.nullable(),
    title: s(),
    description: s(),
    durationMin: z.number().int().nullable(),
    target: sessionTargetWire
      .nullable()
      .describe('Full replacement target (copy the current one and modify), or null to keep it.'),
  }),
  reason: z.string(),
})

const addWire = z.object({
  type: z.literal('add_session'),
  weekNumber: z.number().int(),
  dayOfWeek: z.number().int().describe('1=Monday … 7=Sunday'),
  sessionType: sessionTypeSchema,
  title: z.string(),
  description: s(),
  durationMin: z.number().int().nullable(),
  target: sessionTargetWire.nullable(),
  reason: z.string(),
})

const deleteWire = z.object({
  type: z.literal('delete_session'),
  sessionId: z.number().int(),
  reason: z.string(),
})

const resetWire = z.object({
  type: z.literal('reset_session'),
  sessionId: z.number().int(),
  reason: z.string(),
})

export const coachReplyWireSchema = z.object({
  assistantMessage: z.string(),
  detectedIntent: z.enum(['question', 'plan_change', 'question_and_plan_change']),
  actions: z.array(z.union([moveWire, updateWire, addWire, deleteWire, resetWire])),
  safetyNotes: z.array(z.string()),
  followUpQuestions: z.array(z.string()),
})

/**
 * The SDK's vendored zod-to-json-schema renders `z.string().nullable()` as the
 * OpenAPI-style `{ type: 'string', nullable: true }`. The Structured Outputs
 * docs only document the JSON-Schema union form (`type: ['string', 'null']`),
 * so rewrite to that — if `nullable` were ignored the model could not emit
 * null and would fill unused fields with junk ("" titles) that fail Zod.
 */
export function toJsonSchemaNullables(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toJsonSchemaNullables)
  if (!node || typeof node !== 'object') return node
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    out[k] = toJsonSchemaNullables(v)
  }
  if (out.nullable === true && typeof out.type === 'string') {
    out.type = [out.type, 'null']
    delete out.nullable
  }
  return out
}

const generated = zodResponseFormat(coachReplyWireSchema, 'coach_reply')

/** Plain (non-parseable) response_format for `chat.completions.create`. */
export const COACH_RESPONSE_FORMAT = {
  type: 'json_schema' as const,
  json_schema: {
    name: generated.json_schema.name,
    strict: true,
    schema: toJsonSchemaNullables(generated.json_schema.schema) as Record<string, unknown>,
  },
}

/**
 * Strict mode makes the model emit every key, using null for "not set".
 * Recursively drop null-valued object keys so the domain schema sees the
 * optional-field shape it expects (e.g. an `update_session.changes` with only
 * the keys the model actually changed). Array elements are kept as-is.
 *
 * Trade-off: `changes.description: null` can no longer mean "clear the
 * description" — the model can send an empty string for that.
 */
export function normalizeWireReply(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeWireReply)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === null) continue
      out[k] = normalizeWireReply(v)
    }
    return out
  }
  return value
}

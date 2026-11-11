import { z } from 'zod/v4'
import { requireAuth } from '../../utils/require-auth'
import { MORNING_BRIEF_HOURS, setNotificationPrefs, type Prefs } from '../../services/notifications/send'

const bodySchema = z.object({
  sundayReplan: z.boolean().optional(),
  friendEmail: z.boolean().optional(),
  morningBrief: z.boolean().optional(),
  pushFeelPrompt: z.boolean().optional(),
  pushThresholds: z.boolean().optional(),
  pushWatchCheck: z.boolean().optional(),
  pushReadiness: z.boolean().optional(),
  morningBriefHour: z
    .number()
    .int()
    .refine((h) => (MORNING_BRIEF_HOURS as readonly number[]).includes(h))
    .optional(),
})

/** PUT /api/notifications/prefs: change any of the switches. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid notification settings.' })
  const patch: Partial<Prefs> = {}
  for (const [k, v] of Object.entries(parsed.data)) if (v !== undefined) (patch as Record<string, unknown>)[k] = v
  return setNotificationPrefs(user.id, patch)
})

import { z } from 'zod'

/**
 * Athlete profile — demographics + soft context. Every field is optional so the
 * onboarding wizard can persist partial state and users can fill the rest later
 * from /settings/profile.
 */
export const athleteProfileSchema = z.object({
  gender: z.enum(['male', 'female', 'unspecified']).optional().nullable(),
  // ISO date (YYYY-MM-DD), kept as a string so client forms don't have to parse.
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
    .optional()
    .nullable(),
  heightCm: z.number().int().min(80).max(260).optional().nullable(),
  weightKg: z.number().min(25).max(250).optional().nullable(),
  maxHr: z.number().int().min(100).max(230).optional().nullable(),
  sportsBackground: z.string().max(2000).optional().nullable(),
  identityText: z.string().max(1000).optional().nullable(),
  contextText: z.string().max(2000).optional().nullable(),
})

export type AthleteProfileInput = z.infer<typeof athleteProfileSchema>

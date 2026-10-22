import { requireAuth } from '../../utils/require-auth'
import { loadIntervalsCreds, getWorkoutSettings } from '../../services/workouts/settings'
import { IntervalsIcuApiError, parseWorkoutText } from '../../services/sync/intervalsIcu'
import { parseWorkout } from '~~/shared/workout/parse'
import { compareDocs } from '~~/shared/workout/compare'
import { INTERVALS_TYPE, type WorkoutStep } from '~~/shared/workout/types'
import { verifyWorkoutInputSchema, type ApiVerifyResult } from '~~/shared/schemas/workouts'

/**
 * Have intervals.icu parse the text and diff it against our preview. It uses
 * a temporary library folder that is deleted straight away; the calendar is
 * never touched, so nothing reaches the watch.
 */
export default defineEventHandler(async (event): Promise<ApiVerifyResult> => {
  const user = requireAuth(event)
  const parsed = verifyWorkoutInputSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid workout', data: parsed.error.flatten() })
  }
  const { sport, text } = parsed.data
  const creds = await loadIntervalsCreds(user.id)
  if (!creds) {
    throw createError({ statusCode: 400, statusMessage: 'intervals.icu is not connected. Connect it in Settings → Sync first.' })
  }

  try {
    const [{ zoneCounts }, theirs] = await Promise.all([
      getWorkoutSettings(user.id),
      parseWorkoutText(creds, { type: INTERVALS_TYPE[sport], description: text }),
    ])
    const ours = parseWorkout(text, { sport, zoneCounts: zoneCounts[sport] }).doc
    const theirSteps = (theirs.workout_doc?.steps ?? []) as WorkoutStep[]
    return {
      diffs: compareDocs(ours, { steps: theirSteps }),
      intervals: {
        steps: theirSteps.length,
        movingTime: theirs.moving_time ?? null,
        distance: theirs.distance ?? null,
        load: theirs.icu_training_load ?? null,
      },
    }
  } catch (err) {
    if (err instanceof IntervalsIcuApiError) {
      throw createError({ statusCode: 502, statusMessage: err.message })
    }
    throw err
  }
})

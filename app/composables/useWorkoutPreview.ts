import type { Ref } from 'vue'
import { parseWorkout } from '~~/shared/workout/parse'
import { resolveWorkout } from '~~/shared/workout/resolve'
import type { WorkoutSport } from '~~/shared/workout/types'
import type { ApiWorkoutSettings } from '~~/shared/schemas/workouts'

/**
 * The athlete's intervals.icu sport settings, fetched once per page load and
 * shared by every builder/card that needs them. Client-only: during SSR it
 * stays null and previews render with % targets only.
 */
export function useWorkoutSettings() {
  const state = useState<ApiWorkoutSettings | null>('workout-settings', () => null)
  const loading = useState<boolean>('workout-settings-loading', () => false)
  const api = useApi()

  async function load(fresh = false) {
    if (import.meta.server) return
    if (loading.value || (state.value && !fresh)) return
    loading.value = true
    try {
      state.value = await api<ApiWorkoutSettings>('/api/workouts/settings', { query: fresh ? { fresh: '1' } : {} })
    } catch {
      // Preview still works without settings (percent targets, no watts/paces).
    } finally {
      loading.value = false
    }
  }

  onMounted(() => load())
  return { settings: state, loading, refresh: () => load(true) }
}

/** Live parse + resolve of builder text. Pure and cheap, so it runs on every keystroke. */
export function useWorkoutPreview(
  text: Ref<string>,
  sport: Ref<WorkoutSport>,
  settings: Ref<ApiWorkoutSettings | null>,
) {
  const parsed = computed(() =>
    parseWorkout(text.value, { sport: sport.value, zoneCounts: settings.value?.zoneCounts[sport.value] }),
  )
  const resolved = computed(() =>
    resolveWorkout(parsed.value.doc, sport.value, settings.value?.settings[sport.value] ?? {}),
  )
  return { parsed, resolved }
}

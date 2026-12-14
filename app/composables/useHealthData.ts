import type { ApiWellness } from '~~/shared/types/activity'
import type { ApiPlan } from '~~/shared/schemas/plan'
import type { HealthInsightsResponse } from '~~/shared/health'
import { READINESS_HISTORY_DAYS } from '~/composables/useReadiness'

export type FormPoint = { date: string; atl: number | null; ctl: number | null; tsb: number | null; load: number }
type SyncStatus = { connected: boolean }

/** Readiness baseline needed for the oldest day of the 35-day
 *  recovery-vs-load overlay and the 14-day strip. */
const FETCH_DAYS = READINESS_HISTORY_DAYS + 35

const errMsg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback)

/**
 * Data the Health pages share. Each page asks only for what it shows:
 * `{ plan: true }` (today's directive), `{ form: true }` (recovery-vs-load),
 * `{ insights: true }` (trends). Wellness history and the connection check
 * are always loaded. Call `load()` from the page's setup without awaiting it:
 * the page renders at once (`gate` is 'loading' until the first load) and fills in.
 */
export function useHealthData(need: { plan?: boolean; form?: boolean; insights?: boolean } = {}) {
  const api = useApi()
  // Cached across navigation and shared by the Health pages: switching tabs or coming back
  // shows the last data at once while load() refreshes it.
  const history = usePageCache<ApiWellness[]>('health:history', () => [])
  const form = usePageCache<FormPoint[]>('health:form', () => [])
  const plan = usePageCache<ApiPlan | null>('health:plan', () => null)
  /** Wellness has been loaded once (now or on an earlier visit). Until then the page shows a skeleton. */
  const loaded = usePageCache('health:loaded', () => false)
  const loading = ref(false)
  const error = ref<string | null>(null)
  const formError = ref<string | null>(null)
  const planError = ref<string | null>(null)
  const insightsData = usePageCache<HealthInsightsResponse | null>('health:insights', () => null)
  const insightsRange = usePageCache('health:insightsRange', () => '180')
  const insightsError = ref<string | null>(null)
  const syncStatus = usePageCache<SyncStatus | null>('health:syncStatus', () => null)
  const syncStatusError = ref(false)

  async function loadStatic() {
    const [statusRes, summaryRes, planRes] = await Promise.allSettled([
      api<SyncStatus>('/api/sync/intervals-icu/status'),
      need.form ? api<{ form: FormPoint[] }>('/api/stats/summary', { query: { days: 90 } }) : Promise.resolve(null),
      need.plan ? api<{ plan: ApiPlan | null }>('/api/plan/active') : Promise.resolve(null),
    ])
    if (statusRes.status === 'fulfilled') syncStatus.value = statusRes.value
    else syncStatusError.value = true
    if (summaryRes.status === 'fulfilled') {
      if (summaryRes.value) form.value = summaryRes.value.form
      formError.value = null
    } else {
      formError.value = errMsg(summaryRes.reason, 'Failed to load training load.')
    }
    if (planRes.status === 'fulfilled') {
      if (planRes.value) plan.value = planRes.value.plan
      planError.value = null
    } else {
      planError.value = errMsg(planRes.reason, 'Failed to load your plan.')
    }
  }

  async function loadWellness() {
    loading.value = true
    error.value = null
    try {
      const today = new Date()
      const from = new Date(today.getTime() - FETCH_DAYS * 24 * 60 * 60 * 1000)
      const iso = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const data = await api<{ entries: ApiWellness[] }>('/api/wellness', {
        query: { from: iso(from), to: iso(today) },
      })
      history.value = data.entries.sort((a, b) => (a.date < b.date ? -1 : 1))
    } catch (e) {
      error.value = errMsg(e, 'Failed to load wellness data.')
    } finally {
      loading.value = false
      loaded.value = true
    }
  }

  async function loadInsights() {
    if (!need.insights) return
    try {
      insightsData.value = await api<HealthInsightsResponse>('/api/wellness/insights', { query: { range: insightsRange.value } })
      insightsError.value = null
    } catch (e) {
      insightsError.value = errMsg(e, 'Failed to compute insights.')
    }
  }
  watch(insightsRange, loadInsights)

  const load = () => Promise.all([loadStatic(), loadWellness(), loadInsights()]).then(() => undefined)

  /** Banner lines for whatever this page needed and could not get. */
  const problems = computed(() => {
    const out: string[] = []
    if (error.value) out.push(`Wellness: ${error.value}`)
    if (need.form && formError.value) out.push(`Training load: ${formError.value}. Recovery vs load is unavailable.`)
    if (need.plan && planError.value) out.push(`Plan: ${planError.value}. Today's directive is unavailable.`)
    if (need.insights && insightsError.value) out.push(`Insights: ${insightsError.value}`)
    if (syncStatusError.value) out.push("Couldn't check your intervals.icu connection.")
    return out
  })

  /** Shell gate: skeleton before the first load, else error / connect / content. */
  const gate = computed<'loading' | 'error' | 'connect' | null>(() => {
    if (history.value.length > 0) return null
    if (!loaded.value) return 'loading'
    if (error.value) return 'error'
    return syncStatus.value && !syncStatus.value.connected ? 'connect' : null
  })

  return {
    history, form, plan, loading, error, syncStatus, insightsData, insightsRange, problems, load, gate,
  }
}

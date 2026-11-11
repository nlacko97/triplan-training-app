import { requireAuth } from '../../../utils/require-auth'
import {
  loadLearnFitness,
  loadLearnLongSessions,
  loadLearnReadiness,
  loadLearnRecords,
  loadLearnSessions,
  loadLearnThresholds,
  loadLearnWellness,
} from '../../../services/learn/yourData'
import {
  LEARN_RECORD_CATEGORIES,
  LEARN_SESSION_KINDS,
  LEARN_WELLNESS_METRICS,
  LEARN_WIDGETS,
  type LearnRecordCategory,
  type LearnSessionsKind,
  type LearnWellnessMetric,
  type LearnWidget,
} from '../../../../shared/learn/yourData'

/**
 * "In your data" for a Learn article. Owner-only: reads the signed-in user's
 * own rows and takes no user id, so it can never serve a friend or a public view.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const widget = getRouterParam(event, 'widget') as LearnWidget
  if (!LEARN_WIDGETS.includes(widget)) throw createError({ statusCode: 404, statusMessage: 'Unknown widget' })
  setResponseHeader(event, 'cache-control', 'private, no-store')
  const q = getQuery(event)
  switch (widget) {
    case 'fitness':
      return loadLearnFitness(user.id)
    case 'wellness': {
      const metric = String(q.metric ?? 'hrv') as LearnWellnessMetric
      if (!LEARN_WELLNESS_METRICS.includes(metric)) throw createError({ statusCode: 400, statusMessage: 'Unknown metric' })
      return loadLearnWellness(user.id, metric)
    }
    case 'sessions': {
      const kind = String(q.kind ?? 'load') as LearnSessionsKind
      if (!LEARN_SESSION_KINDS.includes(kind)) throw createError({ statusCode: 400, statusMessage: 'Unknown kind' })
      return loadLearnSessions(user.id, kind)
    }
    case 'thresholds':
      return loadLearnThresholds(user.id)
    case 'readiness':
      return loadLearnReadiness(user.id)
    case 'records': {
      const category = String(q.category ?? 'bike') as LearnRecordCategory
      if (!LEARN_RECORD_CATEGORIES.includes(category)) throw createError({ statusCode: 400, statusMessage: 'Unknown category' })
      return loadLearnRecords(user.id, category)
    }
    default:
      return loadLearnLongSessions(user.id)
  }
})

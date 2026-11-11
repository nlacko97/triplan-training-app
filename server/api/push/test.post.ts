import { requireAuth } from '../../utils/require-auth'
import { pushEnabled, sendPush } from '../../services/notifications/push'

/** POST /api/push/test: send a test notification to every device the athlete turned on. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  if (!pushEnabled()) throw createError({ statusCode: 503, statusMessage: 'Push notifications are not set up on this server.' })
  const r = await sendPush(user.id, {
    title: 'TriPlan notifications are on',
    body: 'This is a test. Your morning brief and plan updates will arrive like this.',
    href: '/settings',
    tag: 'test',
  })
  if (!r.devices) throw createError({ statusCode: 409, statusMessage: 'No device has notifications turned on yet.' })
  return r
})

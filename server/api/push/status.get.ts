import { requireAuth } from '../../utils/require-auth'
import { listSubscriptions, pushEnabled, pushPublicKey } from '../../services/notifications/push'

/**
 * GET /api/push/status: whether the server can send push, the VAPID public
 * key a device subscribes with, and the athlete's subscribed devices (the
 * page compares its own subscription's endpoint to know if this device is on).
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const enabled = pushEnabled()
  const devices = enabled ? await listSubscriptions(user.id) : []
  return {
    enabled,
    publicKey: enabled ? pushPublicKey() : null,
    devices: devices.map((d) => ({ id: d.id, endpoint: d.endpoint, label: d.deviceLabel, createdAt: d.createdAt, lastSentAt: d.lastSentAt })),
  }
})

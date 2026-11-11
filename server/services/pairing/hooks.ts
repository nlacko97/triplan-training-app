import { loadAthleteToday } from '../../utils/athlete-tz'
import { addDaysIso } from '../../utils/date-tz'
import { pairActivitiesFor } from './run'

/**
 * Fire-and-forget entry points. They never throw and never block the caller
 * (a sync, accepting a friend request, changing a share level).
 */

/** After a sync: look at the last 3 athlete-local days. */
export function afterSyncPairing(userId: string): void {
  void (async () => {
    try {
      const today = await loadAthleteToday(userId)
      await pairActivitiesFor(userId, { fromDate: addDaysIso(today, -3), toDate: today })
    } catch (err) {
      console.error('[pairing] post-sync pairing failed:', err)
    }
  })()
}

/** After two people become friends (or sharing is switched on): a 60-day backfill for that pair, both directions. */
export function afterFriendshipPairing(a: string, b: string): void {
  void (async () => {
    try {
      const today = await loadAthleteToday(a)
      const range = { fromDate: addDaysIso(today, -60), toDate: today }
      // One direction is enough (pairs are stored once); `a` loads b's activities too.
      await pairActivitiesFor(a, { ...range, friendIds: [b] })
    } catch (err) {
      console.error('[pairing] friendship backfill failed:', err)
    }
  })()
}

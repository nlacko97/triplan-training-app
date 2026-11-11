import { describe, expect, it } from 'vitest'
import { deviceLabelFrom } from '~~/server/services/notifications/push'
import { pushBodyFrom } from '~~/server/services/notifications/send'

describe('web push helpers', () => {
  it('labels devices without keeping the user agent', () => {
    expect(deviceLabelFrom('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1')).toBe('iPhone · Safari')
    expect(deviceLabelFrom('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36')).toBe('Android · Chrome')
    expect(deviceLabelFrom('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Edg/130.0')).toBe('Mac · Edge')
    expect(deviceLabelFrom(null)).toBeNull()
  })

  it('uses the first non-empty line of the email as the push body, capped', () => {
    expect(pushBodyFrom('\n  Week 12 is drafted.  \nSecond line')).toBe('Week 12 is drafted.')
    const long = 'x'.repeat(300)
    expect(pushBodyFrom(long)).toHaveLength(158)
    expect(pushBodyFrom(long).endsWith('…')).toBe(true)
  })
})

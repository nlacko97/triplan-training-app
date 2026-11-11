import { describe, expect, it } from 'vitest'
import { aiDataPolicy } from '../../shared/consent'

describe('aiDataPolicy (Garmin agreement §15.10)', () => {
  it('no Garmin data: AI reads everything, no consent needed', () => {
    const p = aiDataPolicy({ hasGarminData: false, garminConsent: false, intervalsPrimary: true })
    expect(p).toMatchObject({ useGarminData: true, garminPrimary: false, aiAvailable: true })
  })

  it('Garmin-only athlete without consent: AI off entirely', () => {
    const p = aiDataPolicy({ hasGarminData: true, garminConsent: false, intervalsPrimary: false })
    expect(p).toMatchObject({ useGarminData: false, garminPrimary: true, aiAvailable: false })
  })

  it('Garmin-only athlete with consent: AI on with Garmin data', () => {
    const p = aiDataPolicy({ hasGarminData: true, garminConsent: true, intervalsPrimary: false })
    expect(p).toMatchObject({ useGarminData: true, garminPrimary: true, aiAvailable: true })
  })

  it('intervals.icu + Garmin without consent: AI on, Garmin rows left out', () => {
    const p = aiDataPolicy({ hasGarminData: true, garminConsent: false, intervalsPrimary: true })
    expect(p).toMatchObject({ useGarminData: false, garminPrimary: false, aiAvailable: true })
  })

  it('consent without Garmin data changes nothing', () => {
    const p = aiDataPolicy({ hasGarminData: false, garminConsent: true, intervalsPrimary: false })
    expect(p).toMatchObject({ useGarminData: true, garminPrimary: false, aiAvailable: true })
  })
})

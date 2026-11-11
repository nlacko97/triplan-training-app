/**
 * Company and processor details shown on /privacy, /terms and /legal.
 * Fill in the TODO values before the pages go public (Garmin and Google
 * both review these pages). One place, so the three pages never disagree.
 */

export const LEGAL_UPDATED = '2026-11-11'

export const COMPANY = {
  /** Registered company name, e.g. "Example Software SRL". */
  name: 'TODO: company legal name',
  /** Trade name the app is published under. */
  product: 'TriPlan',
  address: 'TODO: registered office address',
  country: 'Romania',
  /** Trade register number (Nr. Reg. Com.). */
  registration: 'TODO: J00/0000/2026',
  /** Fiscal code (CUI) / VAT number. */
  taxId: 'TODO: RO00000000',
  email: 'TODO: contact@example.com',
  /** Who answers data-protection requests (can be the same address). */
  privacyEmail: 'TODO: privacy@example.com',
  /** Lead supervisory authority for a Romanian controller. */
  authority: {
    name: 'ANSPDCP (Autoritatea Națională de Supraveghere a Prelucrării Datelor cu Caracter Personal)',
    url: 'https://www.dataprotection.ro',
  },
}

export type Processor = { name: string; purpose: string; location: string }

/**
 * Third parties that process personal data for TriPlan. Keep in sync with what
 * is actually deployed (hosting and email are planned, not final).
 */
export const PROCESSORS: Processor[] = [
  { name: 'OpenAI', purpose: 'Generates coach answers, activity debriefs, plan drafts and the Season Wrapped story from the data needed for each request', location: 'USA (EU Standard Contractual Clauses)' },
  // Hosting per docs/plans/production-architecture.md (Workers + R2 + Neon); confirm when deployed.
  { name: 'Cloudflare', purpose: 'Runs the application (Workers), stores activity streams and backups (R2, EU jurisdiction), network security and TLS', location: 'EU storage; edge network global (EU Standard Contractual Clauses)' },
  { name: 'Neon', purpose: 'Stores the database', location: 'EU (Frankfurt)' },
  { name: 'Resend', purpose: 'Sends account emails (verification, password reset)', location: 'TODO: confirm region' },
]

/** Services the athlete connects themselves; their own terms apply to the connection. */
export const SOURCES = [
  { name: 'Garmin Connect', data: 'activities and their files (GPS, heart rate, power, pace, cadence, laps), daily health data (sleep, HRV, resting heart rate, stress, Body Battery, steps), and planned workouts we send to your watch' },
  { name: 'intervals.icu', data: 'activities, daily wellness, training-load figures and sport settings, and planned workouts we send to your calendar' },
  { name: 'Google sign-in', data: 'your name, email address and profile picture' },
]

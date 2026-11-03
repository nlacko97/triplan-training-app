/**
 * Invite-only sign-up. `SIGNUP_ALLOWED_EMAILS` is a comma-separated list of
 * emails and/or `@domain.com` entries. Unset or empty: sign-up is open (local
 * dev). Checked in better-auth's user.create hook, so it covers email and
 * Google sign-ups alike; existing users are never affected.
 */
export function parseAllowlist(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
}

export function isSignupAllowed(email: string, allowlist: string[]): boolean {
  if (!allowlist.length) return true
  const e = email.trim().toLowerCase()
  const domain = e.slice(e.lastIndexOf('@'))
  return allowlist.some((a) => (a.startsWith('@') ? a === domain : a === e))
}

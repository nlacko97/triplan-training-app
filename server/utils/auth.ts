import { APIError, betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { useDb, schema } from '../db/client'
import { sendMail } from './mailer'
import { parseAllowlist } from './signup-allowlist'
import { isInvitedEmail, signupPermitted } from '../services/friends/invites'

/**
 * better-auth singleton. Sessions persisted in Postgres via the Drizzle adapter.
 * The user/session/account/verification tables live in server/db/schema/auth.ts.
 *
 * Custom user fields (role, preferredUnits, timezone) declared in `additionalFields`
 * so the adapter knows about them at runtime.
 */

function createAuth() {
  const db = useDb()
  return betterAuth({
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL ?? 'http://localhost:3000',
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      sendResetPassword: async ({ user, url }) => {
        await sendMail({
          to: user.email,
          subject: 'Reset your TriPlan password',
          text: `Reset link (expires in 1 hour):\n\n${url}`,
        })
      },
    },
    socialProviders: {
      // Stubbed — keys live in .env. When both id + secret are empty, the
      // provider is registered but unusable; the UI hides the button in dev.
      google: {
        clientId: process.env.GOOGLE_CLIENT_ID ?? '',
        clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            // Env allow-list OR an unexpired, unused friend invite addressed to this email.
            const allowlist = parseAllowlist(process.env.SIGNUP_ALLOWED_EMAILS)
            if (!signupPermitted(user.email, allowlist, await isInvitedEmail(user.email))) {
              throw new APIError('FORBIDDEN', { message: 'TriPlan is invite-only for now. Ask for an invite with this email address.' })
            }
            return { data: user }
          },
        },
      },
    },
    user: {
      additionalFields: {
        role: {
          type: 'string',
          required: false,
          defaultValue: 'user',
          input: false, // never settable from client
        },
        preferredUnits: {
          type: 'string',
          required: false,
          defaultValue: 'metric',
        },
        timezone: {
          type: 'string',
          required: false,
          defaultValue: 'UTC',
        },
        onboardingCompletedAt: {
          type: 'date',
          required: false,
          input: false, // set server-side when wizard finishes
        },
      },
    },
  })
}

let _auth: ReturnType<typeof createAuth> | undefined

export function useAuth() {
  if (!_auth) _auth = createAuth()
  return _auth
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)
}

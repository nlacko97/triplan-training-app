# TriPlan

AI-coached triathlon training plans. v3 rebuild — see `MIGRATION_SPEC.md` in the v2 repo for the source spec.

## Status

Feature-complete well beyond the original phases: AI plan generation, policy-gated AI coach,
intervals.icu sync + reconciliation, readiness/health analytics, race predictor, records,
season timeline and more. See **`docs/AUDIT_2026-10.md`** for the current state, recent changes
and open follow-ups, and **`CLAUDE.md`** for conventions (agents read it automatically).

## Stack

- **Nuxt 3** (Vue 3, Nitro) + TypeScript
- **Tailwind** with locked design tokens (Mockup A — Performance Pro)
- **Drizzle ORM** + Postgres 16
- **better-auth** for email/password + Google OAuth, sessions in Postgres
- **Resend** for transactional mail (dev: logs to console)
- **Vitest** unit, **Playwright** E2E

## First-time setup

```bash
# 1. Copy env and generate a secret
cp .env.example .env
# Replace BETTER_AUTH_SECRET with: openssl rand -base64 32

# 2. Start Postgres (port 5433 — avoids collision with v2 app's 5432)
docker compose up -d

# 3. Install deps
npm install

# 4. Generate + apply migrations
npm run db:generate
npm run db:migrate

# 5. Run
npm run dev
```

Open <http://localhost:3000> — you should see the auth page in the Mockup A typography (Anybody display font, Sora body, cream background).

## Scripts

| Command            | Purpose                                         |
| ------------------ | ----------------------------------------------- |
| `npm run dev`      | Nuxt dev server                                 |
| `npm run build`    | Production build                                |
| `npm run typecheck`| `nuxt typecheck`                                |
| `npm run lint`     | ESLint                                          |
| `npm run format`   | Prettier write                                  |
| `npm test`         | Vitest (unit)                                   |
| `npm run test:e2e` | Playwright (auto-starts dev server)             |
| `npm run db:generate` | Generate a new Drizzle migration            |
| `npm run db:migrate`  | Apply pending migrations                    |
| `npm run db:studio`   | Drizzle Studio (DB UI)                      |

## Layout map

```
app/
├─ assets/css/main.css     ← design tokens + grain overlay
├─ components/ui/          ← Card, StatTile, ChipLabel, MonoLabel, NavBottom, NavRail
├─ composables/            ← useCurrentUser
├─ layouts/                ← default (shell), auth (login/register)
├─ lib/auth-client.ts      ← browser-side better-auth
├─ middleware/auth.ts      ← page guard
├─ pages/                  ← index, login, register
└─ plugins/01.load-user.ts ← SSR session prime

server/
├─ api/                    ← Nitro routes (auth, me)
├─ db/
│  ├─ schema/              ← Drizzle tables, split by domain
│  ├─ client.ts            ← useDb() singleton
│  └─ migrate.ts           ← standalone runner
├─ middleware/             ← auth context attached per-request
└─ utils/                  ← auth, mailer, require-auth

shared/
└─ types/                  ← types crossing the client/server boundary
```

## Design tokens (locked)

| Token            | Value     |
| ---------------- | --------- |
| `--bg`           | `#F6F4EE` |
| `--card`         | `#FFFFFF` |
| `--ink`          | `#0A0A0A` |
| `--mute`         | `#6A675F` |
| `--accent`       | `#FF3D2E` |
| `--accent-soft`  | `#FFE7E4` |
| `--positive`     | `#1F6A3D` |
| `--warn`         | `#B85C00` |

Fonts: **Anybody** (display, `'wdth' 90`, 600–800) · **Sora** (body, 300–700) · **JetBrains Mono** (numerics, `'tnum' 1`, 400–700).

## Responsive behavior

- `< 768px` — mockup-faithful mobile: bottom dark nav, single feed centered at `max-w-mobile` (480px).
- `≥ 768px` — fixed left rail (NavRail) replaces bottom nav. Same dark ink treatment.
- `≥ 1100px` — pages may render an optional right rail (today/readiness/race pinned).

## Stubbed integrations

These return / log instead of calling the real provider while keys are empty in `.env`:

- **Google OAuth** — sign-in button shown but unusable until `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` set.
- **Resend** — `sendMail()` logs the message to console.
- **OpenAI** — not yet referenced; needed in Phases 2 + 5.

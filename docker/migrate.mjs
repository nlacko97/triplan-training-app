// Applies pending Drizzle migrations at container start (same as `npm run db:migrate`).
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'
import { fileURLToPath } from 'node:url'

const connectionString = process.env.DATABASE_URL
if (!connectionString) {
  console.error('[migrate] DATABASE_URL is not set')
  process.exit(1)
}

const pool = new pg.Pool({ connectionString, max: 1 })
try {
  console.log('[migrate] applying migrations…')
  await migrate(drizzle(pool), {
    migrationsFolder: fileURLToPath(new URL('./migrations', import.meta.url)),
  })
  console.log('[migrate] done')
} finally {
  await pool.end()
}

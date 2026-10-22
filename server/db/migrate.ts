import 'dotenv/config'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Pool } from 'pg'

async function main() {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    console.error('DATABASE_URL is not set. Copy .env.example to .env first.')
    process.exit(1)
  }

  const pool = new Pool({ connectionString })
  const db = drizzle(pool)

  console.log('Running migrations…')
  await migrate(db, { migrationsFolder: './server/db/migrations' })
  console.log('Migrations complete.')

  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

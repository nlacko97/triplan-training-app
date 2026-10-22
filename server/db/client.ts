import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as schema from './schema'

/**
 * Singleton Drizzle client. Reuses the connection pool across requests on the
 * same Nitro process so we don't exhaust Postgres connections on hot reload.
 */

let _pool: Pool | undefined
let _db: ReturnType<typeof drizzle<typeof schema>> | undefined

export function useDb() {
  if (!_db) {
    const connectionString = process.env.DATABASE_URL
    if (!connectionString) {
      throw new Error('DATABASE_URL is not set. Copy .env.example to .env and configure it.')
    }
    _pool = new Pool({ connectionString, max: 10 })
    _db = drizzle(_pool, { schema })
  }
  return _db
}

export type Db = ReturnType<typeof useDb>
export { schema }

import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { env } from '@/env'
import * as schema from './schema'

export const db = drizzle(postgres(env.DATABASE_URL), {
  schema,
  casing: 'snake_case',
})

// The handle `db.transaction` passes to its callback.
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

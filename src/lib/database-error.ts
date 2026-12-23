import { DrizzleQueryError } from 'drizzle-orm/errors'

// A failed query (Drizzle puts the SQL and its values into the message), or a failure of the
// driver itself, such as a refused connection, which carries a code.
export const isDatabaseError = (error: unknown) =>
  error instanceof DrizzleQueryError ||
  (error instanceof Error && 'code' in error && typeof error.code === 'string')

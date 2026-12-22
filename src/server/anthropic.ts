import Anthropic from '@anthropic-ai/sdk'

import { env } from '@/env'
import { m } from '@/paraglide/messages.js'

// Server-only: imported from server function handlers, never from modules the client
// bundles, so the SDK and this state stay out of the browser.

// AI features need the owner's API key, the user's opt-in and a real account: not a demo, and
// with a confirmed address, so one person cannot collect the daily limit of many accounts.
export function requireAi(user: {
  aiEnabled: boolean
  isAnonymous?: boolean | null
  emailVerified: boolean
}) {
  if (!env.ANTHROPIC_API_KEY) throw new Error(m.txn_ai_not_set_up())
  if (!user.aiEnabled) throw new Error(m.txn_ai_switch_on())
  if (user.isAnonymous) throw new Error(m.txn_ai_needs_account())
  if (!user.emailVerified) throw new Error(m.txn_ai_confirm_email())
}

// The app's languages as Claude should hear them in a prompt.
export const LANGUAGE_NAMES = { en: 'English', hu: 'Hungarian', sk: 'Slovak' }

// Each read costs money on the owner's API key: a ceiling per user and day.
// In memory, which is enough with one app instance; a restart only resets the count.
const READS_PER_DAY = 30
const readsToday = new Map<string, { day: string; count: number }>()

export function countRead(userId: string) {
  const day = new Date().toISOString().slice(0, 10)
  const entry = readsToday.get(userId)
  const count = entry?.day === day ? entry.count + 1 : 1
  if (count > READS_PER_DAY) throw new Error(m.txn_ai_daily_limit())
  readsToday.set(userId, { day, count })
}

let client: Anthropic | undefined

export function anthropic() {
  client ??= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })
  return client
}

// Runs a Claude request; an API failure (bad key, outage, rate limit) reaches the user as a
// short sentence, and only its status goes to the log.
export async function withClaude<T>(call: () => Promise<T>) {
  try {
    return await call()
  } catch (error) {
    if (!(error instanceof Anthropic.APIError)) throw error
    console.error(
      JSON.stringify({
        level: 'error',
        msg: 'claude request failed',
        status: error.status,
      }),
    )
    throw new Error(
      error.status === 429 || error.status === 529
        ? m.txn_ai_busy()
        : m.txn_ai_unavailable(),
    )
  }
}

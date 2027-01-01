import { and, asc, eq, sql } from 'drizzle-orm'

import { db } from '@/db'
import { space, spaceMember } from '@/db/schema'
import { currentDay } from '@/lib/today'
import { m } from '@/paraglide/messages.js'
import { ensureExchangeRates } from '@/server/exchange-rates'
import { createDueTransactions } from '@/server/recurring-due'

// Server-only: imported from server function handlers, never from modules the client
// bundles (a plain export would pull the database driver into the browser).
// The single place that decides whether a user may read or change a space. Every
// space-scoped server function calls it with the space id from its input.
export async function requireMembership(userId: string, spaceId: string) {
  const [row] = await db
    .select({
      id: space.id,
      name: space.name,
      baseCurrency: space.baseCurrency,
      budgetMonthStartDay: space.budgetMonthStartDay,
      personal: sql<boolean>`${space.personalOwnerId} is not null`,
      role: spaceMember.role,
    })
    .from(spaceMember)
    .innerJoin(space, eq(space.id, spaceMember.spaceId))
    .where(
      and(eq(spaceMember.userId, userId), eq(spaceMember.spaceId, spaceId)),
    )
  if (!row) throw new Error(m.acct_space_not_found())
  return row
}

// Viewers can read a space but not change it.
export async function requireWriter(
  userId: string,
  spaceId: string,
  message = m.setup_viewers_cannot_change(),
) {
  const space = await requireMembership(userId, spaceId)
  if (space.role === 'viewer') throw new Error(message)
  return space
}

// Everyone in the space, in the order they joined.
export const memberIds = async (spaceId: string) =>
  (
    await db
      .select({ id: spaceMember.userId })
      .from(spaceMember)
      .where(eq(spaceMember.spaceId, spaceId))
      .orderBy(asc(spaceMember.createdAt), asc(spaceMember.userId))
  ).map((member) => member.id)

// Start of every report: the space, the user's today, recurring payments booked up to it and
// exchange rates fetched, so totals include everything due and convert other currencies.
export async function openReport(userId: string, spaceId: string) {
  const space = await requireMembership(userId, spaceId)
  const today = currentDay()
  await Promise.all([
    createDueTransactions(space.id, today),
    ensureExchangeRates(),
  ])
  return { space, today }
}

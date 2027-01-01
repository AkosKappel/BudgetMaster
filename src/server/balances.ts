import { createServerFn } from '@tanstack/react-start'
import { and, asc, desc, eq, isNotNull } from 'drizzle-orm'
import { z } from 'zod'

import { db, type Tx } from '@/db'
import {
  settlement,
  space,
  spaceMember,
  transaction,
  user,
  wallet,
} from '@/db/schema'
import { memberBalances, settleUp } from '@/lib/balances'
import { currentDay } from '@/lib/today'
import { m } from '@/paraglide/messages.js'
import { authMiddleware } from '@/server/auth'
import { converted } from '@/server/convert'
import { ensureExchangeRates } from '@/server/exchange-rates'
import { requireMembership, requireWriter } from '@/server/membership'
import { spaceInput } from '@/server/spaces'

const membersOf = (within: typeof db | Tx, spaceId: string) =>
  within
    .select({ id: spaceMember.userId, name: user.name })
    .from(spaceMember)
    .innerJoin(user, eq(user.id, spaceMember.userId))
    .where(eq(spaceMember.spaceId, spaceId))
    .orderBy(asc(spaceMember.createdAt), asc(spaceMember.userId))

// Like budgets, other currencies count at the day's exchange rate (I-05).
async function currentBalances(
  within: typeof db | Tx,
  spaceId: string,
  currency: string,
) {
  const [members, expenses, settlements] = await Promise.all([
    membersOf(within, spaceId),
    within
      .select({
        paidBy: transaction.paidBy,
        sharedBy: transaction.sharedBy,
        // Other currencies at the day's rate (I-05); without one the expense stays out.
        amount: converted(
          transaction.amount,
          wallet.currency,
          currency,
          transaction.date,
        ).mapWith(Number),
      })
      .from(transaction)
      .innerJoin(wallet, eq(wallet.id, transaction.walletId))
      .where(
        and(
          eq(transaction.spaceId, spaceId),
          eq(transaction.type, 'expense'),
          isNotNull(transaction.paidBy),
          isNotNull(
            converted(
              transaction.amount,
              wallet.currency,
              currency,
              transaction.date,
            ),
          ),
        ),
      ),
    within
      .select({
        id: settlement.id,
        fromUserId: settlement.fromUserId,
        toUserId: settlement.toUserId,
        amount: settlement.amount,
        date: settlement.date,
        ignored: settlement.ignored,
      })
      .from(settlement)
      .where(eq(settlement.spaceId, spaceId))
      .orderBy(desc(settlement.date), desc(settlement.id)),
  ])

  const balances = memberBalances(
    members.map((m) => m.id),
    expenses.flatMap((e) => (e.paidBy ? [{ ...e, paidBy: e.paidBy }] : [])),
    settlements.filter((s) => !s.ignored),
  )
  return { members, settlements, balances, transfers: settleUp(balances) }
}

// Balances between the members of a shared space and the payments that would clear them.
export const getBalances = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .validator(spaceInput)
  .handler(async ({ context, data }) => {
    const space = await requireMembership(context.user.id, data.spaceId)
    await ensureExchangeRates()
    const { members, settlements, balances, transfers } = await currentBalances(
      db,
      space.id,
      space.baseCurrency,
    )
    const nameOf = (id: string) =>
      members.find((m) => m.id === id)?.name ?? m.acct_former_member()
    return {
      currency: space.baseCurrency,
      canWrite: space.role !== 'viewer',
      currentUserId: context.user.id,
      members: members.map((m) => ({ ...m, balance: balances.get(m.id) ?? 0 })),
      transfers: transfers.map((t) => ({
        ...t,
        fromName: nameOf(t.from),
        toName: nameOf(t.to),
      })),
      recentSettlements: settlements.slice(0, 5).map((s) => ({
        ...s,
        fromName: nameOf(s.fromUserId),
        toName: nameOf(s.toUserId),
      })),
    }
  })

export type Balances = Awaited<ReturnType<typeof getBalances>>

// Records that one member paid another back. Only a payment the balances still ask for, so
// two people pressing "Mark as paid" record it once.
export const recordSettlement = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(
    spaceInput.extend({
      fromUserId: z.string().min(1),
      toUserId: z.string().min(1),
      amount: z.int().positive().max(Number.MAX_SAFE_INTEGER),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireWriter(
      context.user.id,
      data.spaceId,
      m.acct_viewers_cannot_change(),
    )
    await ensureExchangeRates()
    await db.transaction(async (tx) => {
      // Locked, so the second of two requests sees the payment of the first.
      const [{ currency }] = await tx
        .select({ currency: space.baseCurrency })
        .from(space)
        .where(eq(space.id, data.spaceId))
        .for('update')
      const { transfers } = await currentBalances(tx, data.spaceId, currency)
      const open = transfers.some(
        (t) =>
          t.from === data.fromUserId &&
          t.to === data.toUserId &&
          t.amount === data.amount,
      )
      if (!open) throw new Error(m.acct_balances_changed())
      await tx.insert(settlement).values({
        spaceId: data.spaceId,
        fromUserId: data.fromUserId,
        toUserId: data.toUserId,
        amount: data.amount,
        date: currentDay(),
        createdBy: context.user.id,
      })
    })
  })

// Takes a recorded payment back; the debt is open again. Done twice, it changes nothing.
export const undoSettlement = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(spaceInput.extend({ id: z.uuid() }))
  .handler(async ({ context, data }) => {
    const space = await requireWriter(
      context.user.id,
      data.spaceId,
      m.acct_viewers_cannot_change(),
    )
    await db
      .delete(settlement)
      .where(and(eq(settlement.spaceId, space.id), eq(settlement.id, data.id)))
  })

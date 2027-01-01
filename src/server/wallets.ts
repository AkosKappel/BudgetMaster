import { createServerFn } from '@tanstack/react-start'
import { and, eq, isNotNull, ne, or, sql } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '@/db'
import {
  recurringRule,
  savingsGoal,
  transaction,
  wallet,
  walletType,
} from '@/db/schema'
import { CURRENCIES } from '@/lib/currencies'
import { ICONS } from '@/lib/icons'

import { currentDay } from '@/lib/today'
import { m } from '@/paraglide/messages.js'
import { authMiddleware } from '@/server/auth'
import { requireMembership, requireWriter } from '@/server/membership'
import { createDueTransactions } from '@/server/recurring-due'
import { spaceInput } from '@/server/spaces'
import { walletBalances } from '@/server/wallet-balances'

// Every wallet with its balance today, archived ones included so they can be restored.
export const listWallets = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .validator(spaceInput)
  .handler(async ({ context, data }) => {
    const space = await requireMembership(context.user.id, data.spaceId)
    const wallets = await walletBalances(space.id, currentDay(), {
      includeArchived: true,
    })
    return {
      wallets,
      baseCurrency: space.baseCurrency,
      canWrite: space.role !== 'viewer',
    }
  })

export type ManagedWallet = Awaited<
  ReturnType<typeof listWallets>
>['wallets'][number]

const walletInput = spaceInput.extend({
  // Missing for a new wallet.
  id: z.uuid().optional(),
  name: z
    .string()
    .trim()
    .min(1, { error: () => m.setup_enter_name() })
    .max(40),
  type: z.enum(walletType.enumValues),
  currency: z.enum(CURRENCIES),
  // Minor units; negative for a credit card that starts with a debt.
  initialBalance: z
    .int()
    .min(-Number.MAX_SAFE_INTEGER)
    .max(Number.MAX_SAFE_INTEGER),
  icon: z.string().refine((icon) => icon in ICONS, {
    error: () => m.setup_unknown_icon(),
  }),
  color: z.string().regex(/^#[0-9a-f]{6}$/i, {
    error: () => m.setup_choose_colour(),
  }),
})
export type WalletInput = z.input<typeof walletInput>

export const saveWallet = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(walletInput)
  .handler(async ({ context, data }) => {
    const space = await requireWriter(context.user.id, data.spaceId)
    const inSpace = (id: string) =>
      and(eq(wallet.spaceId, space.id), eq(wallet.id, id))

    if (data.id) {
      const [existing] = await db
        .select({ currency: wallet.currency })
        .from(wallet)
        .where(inSpace(data.id))
      if (!existing) throw new Error(m.setup_wallets_not_found())
      // Recurring rules and savings goals hold amounts in its currency too.
      const used =
        (await db.$count(
          transaction,
          or(
            eq(transaction.walletId, data.id),
            eq(transaction.toWalletId, data.id),
          ),
        )) +
        (await db.$count(
          recurringRule,
          or(
            eq(recurringRule.walletId, data.id),
            eq(recurringRule.toWalletId, data.id),
          ),
        )) +
        (await db.$count(savingsGoal, eq(savingsGoal.walletId, data.id)))
      if (used > 0 && existing.currency !== data.currency)
        throw new Error(m.setup_wallets_currency_locked())
    }

    const [duplicate] = await db
      .select({ id: wallet.id })
      .from(wallet)
      .where(
        and(
          eq(wallet.spaceId, space.id),
          sql`lower(${wallet.name}) = lower(${data.name})`,
          data.id ? ne(wallet.id, data.id) : undefined,
        ),
      )
    if (duplicate) throw new Error(m.setup_wallets_duplicate())

    const values = {
      name: data.name,
      type: data.type,
      currency: data.currency,
      initialBalance: data.initialBalance,
      icon: data.icon,
      color: data.color.toLowerCase(),
    }
    if (data.id) {
      await db.update(wallet).set(values).where(inSpace(data.id))
      return { id: data.id }
    }
    const [created] = await db
      .insert(wallet)
      .values({
        ...values,
        spaceId: space.id,
        // New wallets go to the end of the list.
        sortOrder: sql`(select coalesce(max(${wallet.sortOrder}), -1) + 1 from ${wallet} where ${wallet.spaceId} = ${space.id})`,
      })
      .returning({ id: wallet.id })
    return created
  })

// Archived wallets leave balances, totals and pickers; their transactions stay. Recurring
// rules on them are paused, after booking what is due up to today.
export const setWalletArchived = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(spaceInput.extend({ id: z.uuid(), archived: z.boolean() }))
  .handler(async ({ context, data }) => {
    const space = await requireWriter(context.user.id, data.spaceId)
    if (data.archived) await createDueTransactions(space.id, currentDay())
    await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(wallet)
        .set({ archivedAt: data.archived ? new Date() : null })
        .where(and(eq(wallet.spaceId, space.id), eq(wallet.id, data.id)))
        .returning({ id: wallet.id })
      if (!updated) throw new Error(m.setup_wallets_not_found())
      if (data.archived)
        await tx
          .update(recurringRule)
          .set({ paused: true })
          .where(
            and(
              eq(recurringRule.spaceId, space.id),
              isNotNull(recurringRule.nextDate),
              or(
                eq(recurringRule.walletId, data.id),
                eq(recurringRule.toWalletId, data.id),
              ),
            ),
          )
    })
  })

// The order wallets appear in everywhere: balances, pickers and this page.
export const reorderWallets = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(spaceInput.extend({ ids: z.array(z.uuid()).min(1).max(200) }))
  .handler(async ({ context, data }) => {
    const space = await requireWriter(context.user.id, data.spaceId)
    const ids = sql`array[${sql.join(
      data.ids.map((id) => sql`${id}`),
      sql`, `,
    )}]::uuid[]`
    await db
      .update(wallet)
      .set({ sortOrder: sql`array_position(${ids}, ${wallet.id})` })
      .where(and(eq(wallet.spaceId, space.id), sql`${wallet.id} = any(${ids})`))
  })

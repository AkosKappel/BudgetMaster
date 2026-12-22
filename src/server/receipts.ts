import { createServerFn } from '@tanstack/react-start'
import { and, eq, sum } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '@/db'
import { receipt, space as spaceTable, transaction } from '@/db/schema'
import { decodeReceipt } from '@/lib/receipt-image'
import { m } from '@/paraglide/messages.js'
import { authMiddleware } from '@/server/auth'
import { requireWriter } from '@/server/membership'
import { spaceInput } from '@/server/spaces'

// Receipts share the home server's disk with every other app: 100 MB per space is a few
// hundred photos.
const SPACE_LIMIT_BYTES = 100_000_000
// All photos of a demo user together: enough to try it, too little to fill the disk with
// demos nobody signed up for.
const DEMO_LIMIT_BYTES = 2_000_000

const receiptInput = spaceInput.extend({ transactionId: z.uuid() })

// Attaches or replaces the receipt photo of a transaction.
export const saveReceipt = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(receiptInput.extend({ image: z.string().max(1_400_000) }))
  .handler(async ({ context, data }) => {
    const space = await requireWriter(
      context.user.id,
      data.spaceId,
      m.txn_viewers_cannot_change(),
    )
    const image = decodeReceipt(data.image)
    if (!image) throw new Error(m.txn_receipt_invalid())
    const isDemo = context.user.isAnonymous
    const limit = isDemo ? DEMO_LIMIT_BYTES : SPACE_LIMIT_BYTES
    await db.transaction(async (tx) => {
      // Locked, so uploads at the same moment cannot all pass the check.
      await tx
        .select({ id: spaceTable.id })
        .from(spaceTable)
        .where(eq(spaceTable.id, space.id))
        .for('no key update')
      const [owned] = await tx
        .select({ id: transaction.id })
        .from(transaction)
        .where(
          and(
            eq(transaction.id, data.transactionId),
            eq(transaction.spaceId, space.id),
          ),
        )
      if (!owned) throw new Error(m.txn_not_found())
      const [usage] = await tx
        .select({ total: sum(receipt.size).mapWith(Number) })
        .from(receipt)
        .where(
          isDemo
            ? eq(receipt.createdBy, context.user.id)
            : eq(receipt.spaceId, space.id),
        )
      if ((usage?.total ?? 0) + image.bytes.length > limit)
        throw new Error(
          isDemo ? m.txn_receipt_demo_full() : m.txn_receipt_space_full(),
        )
      const values = {
        contentType: image.type,
        size: image.bytes.length,
        data: image.bytes,
        createdBy: context.user.id,
        createdAt: new Date(),
      }
      await tx
        .insert(receipt)
        .values({ transactionId: owned.id, spaceId: space.id, ...values })
        .onConflictDoUpdate({ target: receipt.transactionId, set: values })
    })
  })

export const deleteReceipt = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(receiptInput)
  .handler(async ({ context, data }) => {
    const space = await requireWriter(
      context.user.id,
      data.spaceId,
      m.txn_viewers_cannot_change(),
    )
    await db
      .delete(receipt)
      .where(
        and(
          eq(receipt.transactionId, data.transactionId),
          eq(receipt.spaceId, space.id),
        ),
      )
  })

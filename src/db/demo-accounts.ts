import { and, eq, inArray, lt, or, sql } from 'drizzle-orm'

import { db } from '@/db'
import { seedPersonalDemo } from '@/db/demo-data'
import {
  activityEvent,
  importBatch,
  receipt,
  settlement,
  space,
  spaceInvite,
  spaceMember,
  transaction,
  user,
  wallet,
} from '@/db/schema'
import { createSpace, promoteNextOwners, soleMemberSpaces } from '@/db/spaces'
import { currentDay } from '@/lib/today'

// Server-only. "Try the demo" signs a visitor in as an anonymous user (Better Auth plugin)
// with a private copy of the demo data, so visitors never see each other's changes.

export const DEMO_LIFETIME_HOURS = 48

// The generator keeps its state in the module, so demos are seeded one at a time.
let queue: Promise<unknown> = Promise.resolve()

export function createDemoSpace(userId: string) {
  const run = queue.then(async () => {
    await deleteExpiredDemos()
    // Alex's budget month starts on payday, the 25th.
    const created = await createSpace({
      name: 'Personal',
      ownerId: userId,
      personal: true,
      budgetMonthStartDay: 25,
      // The demo data looks its categories up by their English names.
      locale: 'en',
    })
    await seedPersonalDemo(created.id, userId, currentDay())
  })
  queue = run.catch(() => {})
  return run
}

// Runs whenever a new demo starts, which keeps the table small without a scheduler. A demo
// may outlive its 48 hours while nobody starts a new one; it is fake data either way.
async function deleteExpiredDemos() {
  const cutoff = new Date(Date.now() - DEMO_LIFETIME_HOURS * 3_600_000)
  const expired = db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.isAnonymous, true), lt(user.createdAt, cutoff)))
  await db.transaction(async (tx) => {
    await tx.delete(space).where(soleMemberSpaces(expired))
    await promoteNextOwners(tx, expired)
    await tx.delete(user).where(inArray(user.id, expired))
  })
}

// Better Auth calls this when a demo user signs up or signs in, then deletes the demo user.
// Signing up keeps the demo: its spaces move to the new account, replacing the empty
// personal space created for it a moment ago. Signing in to an existing account with data
// discards the demo instead of mixing fake data into real data.
export async function keepDemoData(demoUserId: string, newUserId: string) {
  await db.transaction(async (tx) => {
    const [personal] = await tx
      .select({ id: space.id })
      .from(space)
      .where(eq(space.personalOwnerId, newUserId))
    const used =
      personal &&
      ((await tx.$count(wallet, eq(wallet.spaceId, personal.id))) > 0 ||
        (await tx.$count(transaction, eq(transaction.spaceId, personal.id))) >
          0)
    if (used) {
      await tx.delete(space).where(soleMemberSpaces(demoUserId))
      await promoteNextOwners(tx, demoUserId)
      return
    }
    if (personal) await tx.delete(space).where(eq(space.id, personal.id))
    await tx
      .update(space)
      .set({ personalOwnerId: newUserId })
      .where(eq(space.personalOwnerId, demoUserId))
    // The account may already be a member of a space the demo shared with it.
    const spacesOf = (userId: string, role?: 'owner') =>
      tx
        .select({ id: spaceMember.spaceId })
        .from(spaceMember)
        .where(
          and(
            eq(spaceMember.userId, userId),
            role && eq(spaceMember.role, role),
          ),
        )
    await tx
      .update(spaceMember)
      .set({ role: 'owner' })
      .where(
        and(
          eq(spaceMember.userId, newUserId),
          inArray(spaceMember.spaceId, spacesOf(demoUserId, 'owner')),
        ),
      )
    await tx
      .delete(spaceMember)
      .where(
        and(
          eq(spaceMember.userId, demoUserId),
          inArray(spaceMember.spaceId, spacesOf(newUserId)),
        ),
      )
    await tx
      .update(spaceMember)
      .set({ userId: newUserId })
      .where(eq(spaceMember.userId, demoUserId))
    // Payments between the two are now payments to oneself.
    await tx
      .delete(settlement)
      .where(
        or(
          and(
            eq(settlement.fromUserId, demoUserId),
            eq(settlement.toUserId, newUserId),
          ),
          and(
            eq(settlement.fromUserId, newUserId),
            eq(settlement.toUserId, demoUserId),
          ),
        ),
      )
    await tx
      .update(settlement)
      .set({ fromUserId: newUserId })
      .where(eq(settlement.fromUserId, demoUserId))
    await tx
      .update(settlement)
      .set({ toUserId: newUserId })
      .where(eq(settlement.toUserId, demoUserId))
    await tx
      .update(settlement)
      .set({ createdBy: newUserId })
      .where(eq(settlement.createdBy, demoUserId))
    await tx
      .update(transaction)
      .set({ createdBy: newUserId })
      .where(eq(transaction.createdBy, demoUserId))
    await tx
      .update(transaction)
      .set({ paidBy: newUserId })
      .where(eq(transaction.paidBy, demoUserId))
    // Someone who was in the space with both accounts then has two shares, as booked.
    await tx
      .update(transaction)
      .set({
        sharedBy: sql`array_replace(${transaction.sharedBy}, ${demoUserId}, ${newUserId})`,
      })
      .where(sql`${demoUserId} = any(${transaction.sharedBy})`)
    await tx
      .update(activityEvent)
      .set({ userId: newUserId })
      .where(eq(activityEvent.userId, demoUserId))
    // The snapshots in it name the payer and who shared, for an undo or a restore.
    await tx
      .update(activityEvent)
      .set({
        details: sql`replace(${activityEvent.details}::text, ${demoUserId}, ${newUserId})::jsonb`,
      })
      .where(
        and(
          inArray(activityEvent.spaceId, spacesOf(newUserId)),
          sql`position(${demoUserId} in ${activityEvent.details}::text) > 0`,
        ),
      )
    await tx
      .update(receipt)
      .set({ createdBy: newUserId })
      .where(eq(receipt.createdBy, demoUserId))
    await tx
      .update(importBatch)
      .set({ createdBy: newUserId })
      .where(eq(importBatch.createdBy, demoUserId))
    await tx
      .update(spaceInvite)
      .set({ invitedBy: newUserId })
      .where(eq(spaceInvite.invitedBy, demoUserId))
  })
}

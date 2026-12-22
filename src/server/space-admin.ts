import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createServerFn } from '@tanstack/react-start'
import { setCookie } from '@tanstack/react-start/server'
import {
  and,
  asc,
  count,
  desc,
  eq,
  isNull,
  ne,
  type SQLWrapper,
  sql,
} from 'drizzle-orm'
import { z } from 'zod'

import { db, type Tx } from '@/db'
import {
  activityEvent,
  budget,
  rateLimit,
  settlement,
  space,
  spaceInvite,
  spaceMember,
  transaction,
  user,
  wallet,
} from '@/db/schema'
import { createSpace as insertSpace } from '@/db/spaces'
import { env } from '@/env'
import { CURRENCIES } from '@/lib/currencies'
import { linkEmail } from '@/lib/email'
import { currentDay } from '@/lib/today'
import { m } from '@/paraglide/messages.js'
import { RESTORE_DAYS } from '@/server/activity-log'
import { authMiddleware } from '@/server/auth'
import { converted } from '@/server/convert'
import { ensureExchangeRates } from '@/server/exchange-rates'
import { requireMembership } from '@/server/membership'
import { ACTIVE_SPACE_COOKIE, spaceInput } from '@/server/spaces'

// Bounds what one account can store: receipts are limited per space.
const SHARED_SPACES = 20
const DEMO_SHARED_SPACES = 3
const INVITE_DAYS = 7
const INVITE_EMAILS_PER_HOUR = 10

const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex')

async function requireOwner(userId: string, spaceId: string) {
  const membership = await requireMembership(userId, spaceId)
  if (membership.role !== 'owner') {
    throw new Error(m.acct_owners_only())
  }
  return membership
}

// Callers lock the space row first (`lockSpace`), so two owners stepping down at the same
// time cannot both see the other one still there.
const ownerCount = async (tx: Tx, spaceId: string) =>
  (
    await tx
      .select({ total: count() })
      .from(spaceMember)
      .where(
        and(eq(spaceMember.spaceId, spaceId), eq(spaceMember.role, 'owner')),
      )
  )[0].total

const lockSpace = (tx: Tx, spaceId: string) =>
  tx
    .select({ id: space.id })
    .from(space)
    .where(eq(space.id, spaceId))
    .for('update')

const rememberSpace = (spaceId: string) =>
  setCookie(ACTIVE_SPACE_COOKIE, spaceId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  })

const settingsInput = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: () => m.acct_space_name_required() })
    .max(60),
  baseCurrency: z.enum(CURRENCIES),
  budgetMonthStartDay: z.int().min(1).max(28),
})

export const createSharedSpace = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(settingsInput)
  .handler(async ({ context, data }) => {
    const max = context.user.isAnonymous ? DEMO_SHARED_SPACES : SHARED_SPACES
    const created = await db.transaction(async (tx) => {
      // Locked, so requests at the same moment cannot all pass the check.
      await tx
        .select({ id: user.id })
        .from(user)
        .where(eq(user.id, context.user.id))
        .for('update')
      const [{ owned }] = await tx
        .select({ owned: count() })
        .from(spaceMember)
        .innerJoin(space, eq(space.id, spaceMember.spaceId))
        .where(
          and(
            eq(spaceMember.userId, context.user.id),
            eq(spaceMember.role, 'owner'),
            isNull(space.personalOwnerId),
          ),
        )
      if (owned >= max) throw new Error(m.acct_spaces_limit({ max }))
      return insertSpace({ ...data, ownerId: context.user.id }, tx)
    })
    rememberSpace(created.id)
    return { id: created.id }
  })

export const updateSpaceSettings = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(spaceInput.extend(settingsInput.shape))
  .handler(async ({ context, data }) => {
    const current = await requireOwner(context.user.id, data.spaceId)
    const { spaceId, ...values } = data
    if (current.baseCurrency !== data.baseCurrency) await ensureExchangeRates()
    await db.transaction(async (tx) => {
      const [locked] = await tx
        .select({ baseCurrency: space.baseCurrency })
        .from(space)
        .where(eq(space.id, spaceId))
        .for('update')
      if (locked.baseCurrency !== data.baseCurrency)
        await convertBaseAmounts(
          tx,
          spaceId,
          locked.baseCurrency,
          data.baseCurrency,
        )
      await tx.update(space).set(values).where(eq(space.id, spaceId))
    })
  })

// Budgets and settlements are stored in the space currency; everything else is in the
// currency of a wallet. Amounts stay at least one minor unit, as the tables require.
async function convertBaseAmounts(
  tx: Tx,
  spaceId: string,
  from: string,
  to: string,
) {
  const today = sql`${currentDay()}::date`
  const inTarget = (amount: SQLWrapper, on: SQLWrapper) =>
    converted(amount, sql`${from}`, to, on)
  const amounts =
    (await tx.$count(budget, eq(budget.spaceId, spaceId))) +
    (await tx.$count(settlement, eq(settlement.spaceId, spaceId)))
  if (amounts === 0) return
  const [{ rate }] = await tx
    .select({ rate: inTarget(sql`100`, today) })
    .from(space)
    .where(eq(space.id, spaceId))
  if (rate === null) throw new Error(m.acct_space_no_rate())
  await tx
    .update(budget)
    .set({ amount: sql`greatest(${inTarget(budget.amount, today)}, 1)` })
    .where(eq(budget.spaceId, spaceId))
  await tx
    .update(settlement)
    .set({
      amount: sql`greatest(${inTarget(settlement.amount, settlement.date)}, 1)`,
    })
    .where(eq(settlement.spaceId, spaceId))
}

// Members for everyone in the space; pending invites only for owners.
export const getSpaceDetails = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .validator(spaceInput)
  .handler(async ({ context, data }) => {
    const membership = await requireMembership(context.user.id, data.spaceId)
    const [[details], members] = await Promise.all([
      db
        .select({
          id: space.id,
          name: space.name,
          personal: sql<boolean>`${space.personalOwnerId} is not null`,
          baseCurrency: space.baseCurrency,
          budgetMonthStartDay: space.budgetMonthStartDay,
        })
        .from(space)
        .where(eq(space.id, data.spaceId)),
      db
        .select({
          userId: user.id,
          name: user.name,
          email: user.email,
          role: spaceMember.role,
          joinedAt: spaceMember.createdAt,
        })
        .from(spaceMember)
        .innerJoin(user, eq(user.id, spaceMember.userId))
        .where(eq(spaceMember.spaceId, data.spaceId))
        .orderBy(asc(spaceMember.createdAt)),
    ])
    const invites =
      membership.role === 'owner'
        ? await db
            .select({
              id: spaceInvite.id,
              email: spaceInvite.email,
              role: spaceInvite.role,
              expiresAt: spaceInvite.expiresAt,
            })
            .from(spaceInvite)
            .where(
              and(
                eq(spaceInvite.spaceId, data.spaceId),
                isNull(spaceInvite.acceptedAt),
              ),
            )
            .orderBy(asc(spaceInvite.createdAt))
        : []
    return {
      ...details,
      role: membership.role,
      currentUserId: context.user.id,
      members,
      invites,
    }
  })

// Counts the invite emails a user sends within an hour from the first one. Kept next to
// Better Auth's own limits, not counted from the invites, which the owner can delete.
// Better Auth prunes rows older than its longest window, an hour in src/lib/auth.ts.
async function countInviteEmail(userId: string) {
  const now = Date.now()
  const expired = sql`${rateLimit.lastRequest} <= ${now - 3_600_000}`
  const [{ sent }] = await db
    .insert(rateLimit)
    .values({
      id: randomUUID(),
      key: `invite-email:${userId}`,
      count: 1,
      lastRequest: now,
    })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        count: sql`case when ${expired} then 1 else ${rateLimit.count} + 1 end`,
        lastRequest: sql`case when ${expired} then ${now} else ${rateLimit.lastRequest} end`,
      },
    })
    .returning({ sent: rateLimit.count })
  return sent
}

// Returns the token once; only its hash is stored. A new invite for the same email
// replaces the pending one, which also works as "send a new link".
export const createInvite = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(
    spaceInput.extend({
      email: z
        .email({ error: () => m.acct_invite_email_invalid() })
        .trim()
        .toLowerCase(),
      role: z.enum(['editor', 'viewer']),
      // Also send the link by email; the owner always gets it to share another way.
      sendEmail: z.boolean().default(false),
    }),
  )
  .handler(async ({ context, data }) => {
    const owner = await requireOwner(context.user.id, data.spaceId)
    if (owner.personal) {
      throw new Error(m.acct_invite_personal())
    }
    if (data.sendEmail) {
      // The email goes out from our domain with a name the user chose, so only verified
      // accounts send it, and only a few an hour.
      if (context.user.isAnonymous || !context.user.emailVerified)
        throw new Error(m.acct_invite_verify_email())
    }
    const [existing] = await db
      .select({ id: user.id })
      .from(spaceMember)
      .innerJoin(user, eq(user.id, spaceMember.userId))
      .where(
        and(
          eq(spaceMember.spaceId, data.spaceId),
          sql`lower(${user.email}) = ${data.email}`,
        ),
      )
    if (existing) throw new Error(m.acct_invite_already_member())
    if (
      data.sendEmail &&
      (await countInviteEmail(context.user.id)) > INVITE_EMAILS_PER_HOUR
    )
      throw new Error(m.acct_invite_rate_limited())

    const token = randomBytes(32).toString('base64url')
    await db.transaction(async (tx) => {
      await tx
        .delete(spaceInvite)
        .where(
          and(
            eq(spaceInvite.spaceId, data.spaceId),
            eq(spaceInvite.email, data.email),
            isNull(spaceInvite.acceptedAt),
          ),
        )
      await tx.insert(spaceInvite).values({
        spaceId: data.spaceId,
        email: data.email,
        role: data.role,
        tokenHash: hashToken(token),
        invitedBy: context.user.id,
        expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
      })
    })
    // If it does not go out, the owner still gets the link to send it another way.
    let emailed = false
    if (data.sendEmail) {
      emailed = await linkEmail({
        to: data.email,
        subject: m.acct_invite_email_subject({
          name: context.user.name,
          space: owner.name,
        }),
        intro:
          data.role === 'editor'
            ? m.acct_invite_email_intro_editor({
                name: context.user.name,
                space: owner.name,
              })
            : m.acct_invite_email_intro_viewer({
                name: context.user.name,
                space: owner.name,
              }),
        action: m.acct_invite_email_action(),
        url: `${new URL(env.BETTER_AUTH_URL).origin}/invite/${token}`,
        outro: m.acct_invite_email_outro({
          days: INVITE_DAYS,
          name: context.user.name,
        }),
      })
    }
    return { token, emailed }
  })

export const revokeInvite = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(spaceInput.extend({ inviteId: z.uuid() }))
  .handler(async ({ context, data }) => {
    await requireOwner(context.user.id, data.spaceId)
    await db
      .delete(spaceInvite)
      .where(
        and(
          eq(spaceInvite.id, data.inviteId),
          eq(spaceInvite.spaceId, data.spaceId),
        ),
      )
  })

const tokenInput = z.object({ token: z.string().min(20).max(100) })

async function findInvite(token: string) {
  const [invite] = await db
    .select({
      id: spaceInvite.id,
      spaceId: spaceInvite.spaceId,
      spaceName: space.name,
      email: spaceInvite.email,
      role: spaceInvite.role,
      expiresAt: spaceInvite.expiresAt,
      acceptedAt: spaceInvite.acceptedAt,
      invitedBy: user.name,
    })
    .from(spaceInvite)
    .innerJoin(space, eq(space.id, spaceInvite.spaceId))
    .leftJoin(user, eq(user.id, spaceInvite.invitedBy))
    .where(eq(spaceInvite.tokenHash, hashToken(token)))
  return invite
}

// What the invite page shows. The status explains why an invite cannot be used.
export const getInvite = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .validator(tokenInput)
  .handler(async ({ context, data }) => {
    const invite = await findInvite(data.token)
    if (!invite) return { status: 'invalid' as const }
    const details = {
      spaceName: invite.spaceName,
      role: invite.role,
      invitedBy: invite.invitedBy,
      email: invite.email,
    }
    if (invite.acceptedAt) return { status: 'used' as const, ...details }
    if (invite.expiresAt < new Date())
      return { status: 'expired' as const, ...details }
    if (invite.email !== context.user.email.toLowerCase()) {
      return { status: 'wrong-account' as const, ...details }
    }
    if (!context.user.emailVerified)
      return { status: 'unconfirmed' as const, ...details }
    return { status: 'ok' as const, ...details }
  })

export const acceptInvite = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(tokenInput)
  .handler(async ({ context, data }) => {
    const invite = await findInvite(data.token)
    if (!invite || invite.acceptedAt || invite.expiresAt < new Date()) {
      throw new Error(m.acct_invite_unusable())
    }
    if (invite.email !== context.user.email.toLowerCase()) {
      throw new Error(m.acct_invite_wrong_email({ email: invite.email }))
    }
    // Anyone can sign up with someone else's address, so holding the link is not enough.
    if (!context.user.emailVerified) {
      throw new Error(m.acct_invite_confirm_email({ email: invite.email }))
    }
    await db.transaction(async (tx) => {
      // Marking it accepted first makes a double click harmless.
      const claimed = await tx
        .update(spaceInvite)
        .set({ acceptedAt: new Date() })
        .where(
          and(eq(spaceInvite.id, invite.id), isNull(spaceInvite.acceptedAt)),
        )
        .returning({ id: spaceInvite.id })
      if (!claimed.length) return
      await tx
        .insert(spaceMember)
        .values({
          spaceId: invite.spaceId,
          userId: context.user.id,
          role: invite.role,
        })
        .onConflictDoNothing()
    })
    rememberSpace(invite.spaceId)
    return { spaceId: invite.spaceId }
  })

export const updateMemberRole = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(
    spaceInput.extend({
      userId: z.string().min(1),
      role: z.enum(['owner', 'editor', 'viewer']),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireOwner(context.user.id, data.spaceId)
    const target = await requireMembership(data.userId, data.spaceId).catch(
      () => {
        throw new Error(m.acct_not_member())
      },
    )
    await db.transaction(async (tx) => {
      await lockSpace(tx, data.spaceId)
      if (target.role === 'owner' && data.role !== 'owner') {
        if ((await ownerCount(tx, data.spaceId)) <= 1) {
          throw new Error(m.acct_needs_owner())
        }
      }
      await tx
        .update(spaceMember)
        .set({ role: data.role })
        .where(
          and(
            eq(spaceMember.spaceId, data.spaceId),
            eq(spaceMember.userId, data.userId),
          ),
        )
    })
  })

// Owners remove others; anyone can remove themselves (leave). The last owner can only leave
// when nobody else is left, and then the space is deleted.
export const removeMember = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(spaceInput.extend({ userId: z.string().min(1) }))
  .handler(async ({ context, data }) => {
    const self = data.userId === context.user.id
    const membership = self
      ? await requireMembership(context.user.id, data.spaceId)
      : await requireOwner(context.user.id, data.spaceId)
    if (membership.personal) throw new Error(m.acct_cannot_leave_personal())

    const target = self
      ? membership
      : await requireMembership(data.userId, data.spaceId).catch(() => {
          throw new Error(m.acct_not_member())
        })
    return db.transaction(async (tx) => {
      await lockSpace(tx, data.spaceId)
      const [{ others }] = await tx
        .select({ others: count() })
        .from(spaceMember)
        .where(
          and(
            eq(spaceMember.spaceId, data.spaceId),
            ne(spaceMember.userId, data.userId),
          ),
        )
      if (
        target.role === 'owner' &&
        (await ownerCount(tx, data.spaceId)) <= 1
      ) {
        if (others > 0) {
          throw new Error(m.acct_owner_before_leaving())
        }
        await tx.delete(space).where(eq(space.id, data.spaceId))
        return { deleted: true }
      }
      await tx
        .delete(spaceMember)
        .where(
          and(
            eq(spaceMember.spaceId, data.spaceId),
            eq(spaceMember.userId, data.userId),
          ),
        )
      return { deleted: false }
    })
  })

export const deleteSpace = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(spaceInput)
  .handler(async ({ context, data }) => {
    const owner = await requireOwner(context.user.id, data.spaceId)
    if (owner.personal) throw new Error(m.acct_cannot_delete_personal())
    await db.delete(space).where(eq(space.id, data.spaceId))
  })

// The last changes to transactions in the space, newest first, for every member to see.
export const listActivity = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .validator(spaceInput)
  .handler(async ({ context, data }) => {
    const member = await requireMembership(context.user.id, data.spaceId)
    const events = await db
      .select({
        id: activityEvent.id,
        action: activityEvent.action,
        details: activityEvent.details,
        createdAt: activityEvent.createdAt,
        userId: activityEvent.userId,
        userName: user.name,
        currency: sql<string>`coalesce(${wallet.currency}, ${member.baseCurrency})`,
        // A recent deletion with a snapshot whose transaction is not back yet.
        restorable: sql<boolean>`${activityEvent.action} = 'deleted'
          and ${activityEvent.details} ? 'snapshot'
          and ${activityEvent.createdAt} > now() - make_interval(days => ${RESTORE_DAYS})
          and not exists (select 1 from ${transaction} where ${transaction.id} = ${activityEvent.transactionId})`,
        // The newest change of a transaction that still exists, with the state before it.
        undoable: sql<boolean>`${activityEvent.action} = 'updated'
          and ${activityEvent.details} ? 'previous'
          and ${activityEvent.createdAt} > now() - make_interval(days => ${RESTORE_DAYS})
          and exists (select 1 from ${transaction} where ${transaction.id} = ${activityEvent.transactionId})
          and not exists (select 1 from activity_event later where later.transaction_id = ${activityEvent.transactionId}
            and (later.created_at, later.id) > (${activityEvent.createdAt}, ${activityEvent.id}))`,
      })
      .from(activityEvent)
      .leftJoin(user, eq(user.id, activityEvent.userId))
      .leftJoin(
        wallet,
        sql`${wallet.id} = (${activityEvent.details}->>'walletId')::uuid`,
      )
      .where(eq(activityEvent.spaceId, member.id))
      .orderBy(desc(activityEvent.createdAt))
      .limit(30)
    return events.map((e) => ({
      ...e,
      createdAt: e.createdAt.toISOString(),
      isMe: e.userId === context.user.id,
    }))
  })

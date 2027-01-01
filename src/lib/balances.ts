// Who owes whom in a shared space (I-09). An expense paid by one member out of their own
// pocket is shared equally by whoever was a member when it was booked; a settlement moves
// money back. People who left keep their open debts, so balances of the others stay the same.

export interface PaidExpense {
  paidBy: string
  amount: number
  // Who shares it, in the order they joined; null for rows booked without (a version from
  // before this was stored): the current members then share it.
  sharedBy: string[] | null
}

export interface Settlement {
  fromUserId: string
  toUserId: string
  amount: number
}

export interface Transfer {
  from: string
  to: string
  amount: number
}

// Who shares an expense that is being booked or changed: everyone in the space now, but an
// expense that already had its list keeps it, so a later edit does not bring in new members.
// Null without a payer (shared money), or when one who left has no list to keep.
export function sharersOf(
  paidBy: string | null,
  memberIds: string[],
  previous?: { paidBy?: string | null; sharedBy?: string[] | null } | null,
): string[] | null {
  if (!paidBy) return null
  if (
    previous?.paidBy &&
    previous.sharedBy &&
    (previous.paidBy === paidBy || previous.sharedBy.includes(paidBy))
  )
    return previous.sharedBy
  return memberIds.includes(paidBy) ? memberIds : null
}

// Net balance per person in minor units: positive means the others owe them. Shares are
// whole minor units; the leftover cents go to the first ones, so balances add up to 0.
export function memberBalances(
  memberIds: string[],
  expenses: PaidExpense[],
  settlements: Settlement[],
) {
  const balances = new Map(memberIds.map((id) => [id, 0]))
  const add = (id: string, amount: number) =>
    balances.set(id, (balances.get(id) ?? 0) + amount)

  for (const { paidBy, amount, sharedBy } of expenses) {
    const sharers = sharedBy ?? (memberIds.includes(paidBy) ? memberIds : [])
    if (sharers.length === 0) continue
    add(paidBy, amount)
    const share = Math.floor(amount / sharers.length)
    const leftover = amount - share * sharers.length
    sharers.forEach((id, i) => {
      add(id, -(share + (i < leftover ? 1 : 0)))
    })
  }
  for (const { fromUserId, toUserId, amount } of settlements) {
    add(fromUserId, amount)
    add(toUserId, -amount)
  }
  return balances
}

// Payments that clear every balance: the biggest debtor pays the biggest creditor until
// one of them is even. At most one payment fewer than there are members.
export function settleUp(balances: Map<string, number>): Transfer[] {
  const owed = [...balances]
    .filter(([, b]) => b > 0)
    .map(([id, b]) => ({ id, left: b }))
  const owing = [...balances]
    .filter(([, b]) => b < 0)
    .map(([id, b]) => ({ id, left: -b }))
  const transfers: Transfer[] = []
  for (;;) {
    owed.sort((a, b) => b.left - a.left)
    owing.sort((a, b) => b.left - a.left)
    const creditor = owed[0]
    const debtor = owing[0]
    if (!creditor?.left || !debtor?.left) return transfers
    const amount = Math.min(creditor.left, debtor.left)
    transfers.push({ from: debtor.id, to: creditor.id, amount })
    creditor.left -= amount
    debtor.left -= amount
  }
}

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { memberBalances, settleUp, sharersOf } from './balances.ts'

test('an expense paid by one member is shared equally', () => {
  const balances = memberBalances(
    ['sam', 'jo'],
    [{ paidBy: 'sam', amount: 8000, sharedBy: ['sam', 'jo'] }],
    [],
  )
  assert.deepEqual(Object.fromEntries(balances), { sam: 4000, jo: -4000 })
  assert.deepEqual(settleUp(balances), [
    { from: 'jo', to: 'sam', amount: 4000 },
  ])
})

test('odd cents go to the first members, so balances add up to zero', () => {
  const balances = memberBalances(
    ['a', 'b', 'c'],
    [{ paidBy: 'c', amount: 1000, sharedBy: ['a', 'b', 'c'] }],
    [],
  )
  assert.deepEqual(Object.fromEntries(balances), { a: -334, b: -333, c: 667 })
  assert.equal(
    [...balances.values()].reduce((sum, b) => sum + b, 0),
    0,
  )
})

test('someone joining or leaving does not change what was settled', () => {
  const expenses = [
    { paidBy: 'sam', amount: 9000, sharedBy: ['sam', 'jo', 'kim'] },
  ]
  const settlements = [
    { fromUserId: 'jo', toUserId: 'sam', amount: 3000 },
    { fromUserId: 'kim', toUserId: 'sam', amount: 3000 },
  ]
  for (const members of [
    ['sam', 'jo', 'kim'],
    ['sam', 'jo'],
    ['sam', 'jo', 'kim', 'new'],
  ]) {
    const balances = memberBalances(members, expenses, settlements)
    assert.ok([...balances.values()].every((b) => b === 0))
    assert.deepEqual(settleUp(balances), [])
  }
  // Leaving without paying back keeps the debt open, and only that one.
  assert.deepEqual(
    settleUp(memberBalances(['sam', 'jo'], expenses, settlements.slice(0, 1))),
    [{ from: 'kim', to: 'sam', amount: 3000 }],
  )
})

test('expenses without a stored list are shared by the current members', () => {
  const balances = memberBalances(
    ['sam', 'jo'],
    [
      { paidBy: 'sam', amount: 8000, sharedBy: null },
      { paidBy: 'gone', amount: 99999, sharedBy: null },
      { paidBy: 'gone', amount: 99999, sharedBy: [] },
    ],
    [{ fromUserId: 'jo', toUserId: 'sam', amount: 1000 }],
  )
  assert.deepEqual(Object.fromEntries(balances), { sam: 3000, jo: -3000 })
})

test('an expense keeps who shared it through later edits', () => {
  const members = ['sam', 'jo', 'new']
  const previous = { paidBy: 'sam', sharedBy: ['sam', 'jo'] }
  assert.deepEqual(sharersOf('sam', members), members)
  assert.deepEqual(sharersOf('sam', members, previous), ['sam', 'jo'])
  assert.deepEqual(sharersOf('jo', members, previous), ['sam', 'jo'])
  assert.deepEqual(sharersOf('new', members, previous), members)
  assert.equal(sharersOf(null, members, previous), null)
  // Shared money until now, and a row from a version that stored no list.
  const shared = { paidBy: null, sharedBy: null }
  assert.deepEqual(sharersOf('sam', members, shared), members)
  const old = { paidBy: 'sam', sharedBy: null }
  assert.deepEqual(sharersOf('sam', members, old), members)
  // The payer left: nothing to keep, or the empty list from the migration.
  assert.equal(sharersOf('gone', members, { paidBy: 'gone' }), null)
  const left = { paidBy: 'gone', sharedBy: [] }
  assert.deepEqual(sharersOf('gone', members, left), [])
})

test('settling up clears everyone with few payments', () => {
  const transfers = settleUp(
    new Map([
      ['a', 6000],
      ['b', -1000],
      ['c', -2000],
      ['d', -3000],
    ]),
  )
  assert.deepEqual(transfers, [
    { from: 'd', to: 'a', amount: 3000 },
    { from: 'c', to: 'a', amount: 2000 },
    { from: 'b', to: 'a', amount: 1000 },
  ])
  assert.deepEqual(settleUp(new Map([['a', 0]])), [])
})

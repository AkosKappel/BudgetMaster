import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ledgerDate } from './ledger-date.ts'

test('ledger dates stay within 1970 to 2100', () => {
  for (const date of ['1970-01-01', '2026-02-28', '2100-12-31'])
    assert.equal(ledgerDate.safeParse(date).success, true, date)
  for (const date of ['0001-01-01', '0202-10-01', '9999-12-31', '2026-02-30'])
    assert.equal(ledgerDate.safeParse(date).success, false, date)
})

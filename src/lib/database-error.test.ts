import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DrizzleQueryError } from 'drizzle-orm/errors'

import { isDatabaseError } from './database-error.ts'

test('query and connection errors are database errors, our own messages are not', () => {
  assert.ok(isDatabaseError(new DrizzleQueryError('select 1', ['secret'])))
  const refused = Object.assign(new Error('connect'), { code: 'ECONNREFUSED' })
  assert.ok(isDatabaseError(refused))
  assert.equal(isDatabaseError(new Error('Name is taken')), false)
  assert.equal(isDatabaseError({ to: '/sign-in', code: 'redirect' }), false)
})

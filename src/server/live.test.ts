import assert from 'node:assert/strict'
import { test } from 'node:test'

import { takeStream } from './live.ts'

test('a user can hold ten live streams, and a closed one makes room', () => {
  const releases = Array.from({ length: 10 }, () => takeStream('sam'))
  assert.ok(releases.every(Boolean))
  assert.equal(takeStream('sam'), null)
  assert.ok(takeStream('jo'))

  // A stream can end twice (the request aborts, then the stream is cancelled).
  releases[0]?.()
  releases[0]?.()
  assert.ok(takeStream('sam'))
  assert.equal(takeStream('sam'), null)
})

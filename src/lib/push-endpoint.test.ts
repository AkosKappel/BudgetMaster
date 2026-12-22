import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isPushEndpoint } from './push-endpoint.ts'

test('only the push services of browsers are accepted', () => {
  for (const url of [
    'https://fcm.googleapis.com/fcm/send/abc:def',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/abc',
    'https://wns2-db5p.notify.windows.com/w/?token=abc',
  ])
    assert.equal(isPushEndpoint(url), true, url)
  for (const url of [
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com:8443/abc',
    'https://fcm.googleapis.com.example.com/abc',
    'https://example.com/?fcm.googleapis.com',
    'https://fcm.googleapis.com@127.0.0.1/abc',
    'https://127.0.0.1/abc',
    'not a url',
    '',
  ])
    assert.equal(isPushEndpoint(url), false, url)
})

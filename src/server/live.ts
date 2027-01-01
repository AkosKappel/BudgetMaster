import { EventEmitter } from 'node:events'

// Server-only. Live updates (R-01): "space X changed" events from server functions to the
// open /api/live streams. In memory, because there is one app instance; with several,
// Postgres LISTEN/NOTIFY or Redis pub/sub would carry them between instances.
const bus = new EventEmitter()
bus.setMaxListeners(0)

export function announceChange(spaceId: string) {
  bus.emit('change', spaceId)
}

export function onChange(listener: (spaceId: string) => void) {
  bus.on('change', listener)
  return () => {
    bus.off('change', listener)
  }
}

// Each open tab or device holds one stream. Enough for those, and a limit on what one account
// can keep open; a tab past it still refetches when it gets the focus.
const MAX_STREAMS = 10
const openStreams = new Map<string, number>()

// Takes one of the user's streams and returns how to give it back, or null at the limit.
export function takeStream(userId: string) {
  const taken = openStreams.get(userId) ?? 0
  if (taken >= MAX_STREAMS) return null
  openStreams.set(userId, taken + 1)
  let released = false
  return () => {
    if (released) return
    released = true
    const left = (openStreams.get(userId) ?? 1) - 1
    if (left) openStreams.set(userId, left)
    else openStreams.delete(userId)
  }
}

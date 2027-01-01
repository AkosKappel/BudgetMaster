import { createFileRoute } from '@tanstack/react-router'
import { and, eq } from 'drizzle-orm'

import { db } from '@/db'
import { spaceMember } from '@/db/schema'
import { auth } from '@/lib/auth'
import { onChange, takeStream } from '@/server/live'

// Keeps proxies (the Cloudflare Tunnel) from closing an idle stream.
const HEARTBEAT_MS = 25_000

// Server-Sent Events (R-01): the id of a space whenever something in it changes, for the
// spaces the user belongs to. Only ids go over the wire; the client refetches through the
// normal, authorised queries.
export const Route = createFileRoute('/api/live')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const session = await auth.api.getSession({ headers: request.headers })
        if (!session) return new Response('Not signed in', { status: 401 })
        const release = takeStream(session.user.id)
        if (!release)
          return new Response('Too many open streams', { status: 429 })
        // Checked per change: a stream stays open while the user joins and leaves spaces.
        const isMember = async (spaceId: string) =>
          (await db.$count(
            spaceMember,
            and(
              eq(spaceMember.userId, session.user.id),
              eq(spaceMember.spaceId, spaceId),
            ),
          )) > 0

        const encoder = new TextEncoder()
        let stop = () => {}
        const stream = new ReadableStream({
          start(controller) {
            const send = (text: string) => {
              try {
                controller.enqueue(encoder.encode(text))
              } catch {
                stop()
              }
            }
            const unsubscribe = onChange((spaceId) => {
              isMember(spaceId)
                .then((member) => member && send(`data: ${spaceId}\n\n`))
                .catch((error) => console.error(error))
            })
            const heartbeat = setInterval(
              () => send(': ping\n\n'),
              HEARTBEAT_MS,
            )
            stop = () => {
              unsubscribe()
              clearInterval(heartbeat)
              release()
            }
            request.signal.addEventListener('abort', () => {
              stop()
              try {
                controller.close()
              } catch {}
            })
            // Gone while the session was looked up, so the listener above never runs.
            if (request.signal.aborted) stop()
            // Retry after 5 s if the connection drops.
            send('retry: 5000\n\n')
          },
          cancel() {
            stop()
          },
        })
        return new Response(stream, {
          headers: {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
          },
        })
      },
    },
  },
})

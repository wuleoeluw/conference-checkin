import { createEventStream, getHeader } from 'h3'
import { subscribeSessionUpdates } from '../../utils/domain'
import { getSessionUpdates } from '../../utils/persistence'
import { usesPrisma } from '../../utils/prisma'

export default defineEventHandler(async (event) => {
  const stream = createEventStream(event)
  const lastEventId = Number.parseInt(
    getHeader(event, 'last-event-id') || '0',
    10
  )
  let cursor = Number.isNaN(lastEventId) || lastEventId < 0 ? 0 : lastEventId

  const unsubscribe = usesPrisma()
    ? () => {}
    : subscribeSessionUpdates(async (update) => {
        if (update.id <= cursor) return
        await stream.push({
          id: String(update.id),
          event: 'session_update',
          data: JSON.stringify(update)
        })
        cursor = update.id
      })

  const missedUpdates = await getSessionUpdates(cursor)
  for (const update of missedUpdates) {
    if (update.id <= cursor) continue
    await stream.push({
      id: String(update.id),
      event: 'session_update',
      data: JSON.stringify(update)
    })
    cursor = update.id
  }

  let polling = false
  const pollTimer = usesPrisma()
    ? setInterval(async () => {
        if (polling) return
        polling = true
        try {
          const updates = await getSessionUpdates(cursor)
          for (const update of updates) {
            await stream.push({
              id: String(update.id),
              event: 'session_update',
              data: JSON.stringify(update)
            })
            cursor = update.id
          }
        } finally {
          polling = false
        }
      }, 2000)
    : undefined

  const heartbeatTimer = setInterval(async () => {
    await stream.push({
      event: 'heartbeat',
      data: JSON.stringify({ now: new Date().toISOString() })
    })
  }, 15000)

  event.node.req.on('close', async () => {
    if (pollTimer) clearInterval(pollTimer)
    clearInterval(heartbeatTimer)
    unsubscribe()
    await stream.close()
  })

  return stream.send()
})

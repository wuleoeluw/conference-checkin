import { createEventStream, getHeader } from 'h3'
import { listSessionUpdates, subscribeSessionUpdates } from '../../utils/domain'

export default defineEventHandler(async (event) => {
  const stream = createEventStream(event)
  const lastEventId = Number.parseInt(
    getHeader(event, 'last-event-id') || '0',
    10
  )
  const since = Number.isNaN(lastEventId) || lastEventId < 0 ? 0 : lastEventId

  const missedUpdates = listSessionUpdates(since)
  for (const update of missedUpdates) {
    await stream.push({
      id: String(update.id),
      event: 'session_update',
      data: JSON.stringify(update)
    })
  }

  const unsubscribe = subscribeSessionUpdates(async (update) => {
    await stream.push({
      id: String(update.id),
      event: 'session_update',
      data: JSON.stringify(update)
    })
  })

  const heartbeatTimer = setInterval(async () => {
    await stream.push({
      event: 'heartbeat',
      data: JSON.stringify({ now: new Date().toISOString() })
    })
  }, 15000)

  event.node.req.on('close', async () => {
    clearInterval(heartbeatTimer)
    unsubscribe()
    await stream.close()
  })

  return stream.send()
})

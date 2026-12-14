import { createEventStream, getHeader } from 'h3'
import {
  subscribeSessionUpdates,
  subscribeVenueUpdates
} from '../../utils/domain'
import { getSessionUpdates, getVenueOccupancy } from '../../utils/persistence'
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

  const unsubscribeVenue = usesPrisma()
    ? () => {}
    : subscribeVenueUpdates(async (update) => {
        await stream.push({
          event: 'venue_update',
          data: JSON.stringify(update)
        })
      })

  let venueSnapshot = new Map(
    (await getVenueOccupancy()).map((venue) => [venue.id, venue.occupied])
  )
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
          const venues = await getVenueOccupancy()
          for (const venue of venues) {
            if (venueSnapshot.get(venue.id) === venue.occupied) continue
            venueSnapshot.set(venue.id, venue.occupied)
            await stream.push({
              event: 'venue_update',
              data: JSON.stringify({
                venue,
                updatedAt: new Date().toISOString()
              })
            })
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
    unsubscribeVenue()
    await stream.close()
  })

  return stream.send()
})

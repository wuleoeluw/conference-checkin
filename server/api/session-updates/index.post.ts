import { createError, readBody } from 'h3'
import { requireSessionUpdatePublisher } from '../../utils/auth'
import { createSessionUpdate } from '../../utils/domain'

interface SessionUpdateBody {
  sessionId?: string
  updateType?:
    'room_change' | 'time_change' | 'speaker_change' | 'cancelled' | 'notice'
  payload?: Record<string, unknown>
}

export default defineEventHandler(async (event) => {
  const staff = requireSessionUpdatePublisher(event)
  const body = await readBody<SessionUpdateBody>(event)

  if (!body?.sessionId?.trim() || !body?.updateType) {
    throw createError({
      statusCode: 400,
      statusMessage: 'sessionId and updateType are required.'
    })
  }

  const update = createSessionUpdate({
    sessionId: body.sessionId.trim(),
    updateType: body.updateType,
    payload: body.payload || {},
    staffId: staff.id
  })

  return {
    data: update
  }
})

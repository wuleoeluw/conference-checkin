import { createError, readBody } from 'h3'
import { requireSessionUpdatePublisher } from '../../utils/auth'
import { publishSessionUpdate } from '../../utils/persistence'

const UPDATE_TYPES = new Set([
  'room_change',
  'time_change',
  'speaker_change',
  'cancelled',
  'notice'
])

interface SessionUpdateBody {
  sessionId?: string
  updateType?:
    'room_change' | 'time_change' | 'speaker_change' | 'cancelled' | 'notice'
  payload?: Record<string, unknown>
}

export default defineEventHandler(async (event) => {
  const staff = requireSessionUpdatePublisher(event)
  const body = await readBody<SessionUpdateBody>(event)

  if (
    typeof body?.sessionId !== 'string' ||
    !body.sessionId.trim() ||
    !body?.updateType ||
    !UPDATE_TYPES.has(body.updateType)
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A valid sessionId and updateType are required.'
    })
  }

  const payload = body.payload || {}
  if (
    body.updateType === 'room_change' &&
    typeof payload.venueId !== 'string'
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: 'venueId is required for room changes.'
    })
  }
  if (body.updateType === 'speaker_change') {
    const speakerName = payload.speakerName
    if (typeof speakerName !== 'string' || !speakerName.trim()) {
      throw createError({
        statusCode: 400,
        statusMessage: 'speakerName is required for speaker changes.'
      })
    }
  }
  if (body.updateType === 'notice') {
    const message = payload.message
    if (typeof message !== 'string' || !message.trim()) {
      throw createError({
        statusCode: 400,
        statusMessage: 'message is required for notices.'
      })
    }
  }
  if (body.updateType === 'time_change') {
    const startAt =
      typeof payload.startAt === 'string' ? new Date(payload.startAt) : null
    const endAt =
      typeof payload.endAt === 'string' ? new Date(payload.endAt) : null
    if (
      !startAt ||
      !endAt ||
      Number.isNaN(startAt.getTime()) ||
      Number.isNaN(endAt.getTime()) ||
      startAt >= endAt
    ) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Valid startAt and endAt are required for time changes.'
      })
    }
  }

  let update
  try {
    update = await publishSessionUpdate({
      sessionId: body.sessionId.trim(),
      updateType: body.updateType,
      payload,
      staffId: staff.id
    })
  } catch (error) {
    if (error instanceof Error && error.message === 'SESSION_NOT_FOUND') {
      throw createError({
        statusCode: 404,
        statusMessage: 'Session not found.'
      })
    }
    throw error
  }

  return {
    data: update
  }
})

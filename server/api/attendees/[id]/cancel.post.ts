import { createError, getRouterParam } from 'h3'
import { requireStaff } from '../../../utils/auth'
import { cancelRegisteredAttendee } from '../../../utils/persistence'

export default defineEventHandler(async (event) => {
  requireStaff(event)
  const attendeeId = getRouterParam(event, 'id')
  if (!attendeeId) {
    throw createError({
      statusCode: 400,
      statusMessage: '找不到參加者編號。'
    })
  }

  try {
    return { data: await cancelRegisteredAttendee(attendeeId) }
  } catch (error) {
    if (!(error instanceof Error)) throw error
    if (error.message === 'ATTENDEE_NOT_FOUND') {
      throw createError({ statusCode: 404, statusMessage: '找不到參加者。' })
    }
    if (error.message === 'ATTENDEE_ALREADY_CHECKED_IN') {
      throw createError({
        statusCode: 409,
        statusMessage: '參加者已完成報到，無法取消報名。'
      })
    }
    if (error.message === 'ATTENDEE_NOT_CANCELLABLE') {
      throw createError({
        statusCode: 409,
        statusMessage: '此參加者目前已取消或已更換。'
      })
    }
    throw error
  }
})

import { createError, getRouterParam, readBody } from 'h3'
import { requireStaff } from '../../../utils/auth'
import { replaceRegisteredAttendee } from '../../../utils/persistence'

interface ReplaceAttendeeBody {
  name?: string
  mobile?: string
  email?: string | null
  reason?: string
}

export default defineEventHandler(async (event) => {
  const staff = requireStaff(event)
  const attendeeId = getRouterParam(event, 'id')
  if (!attendeeId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Missing attendee id in route.'
    })
  }

  const body = await readBody<ReplaceAttendeeBody>(event)
  if (!body?.name?.trim() || !body?.mobile?.trim()) {
    throw createError({
      statusCode: 400,
      statusMessage: 'name and mobile are required.'
    })
  }

  try {
    const result = await replaceRegisteredAttendee({
      originalAttendeeId: attendeeId,
      name: body.name,
      mobile: body.mobile,
      email: body.email,
      reason: body.reason,
      staffId: staff.id
    })

    return {
      data: result
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'ATTENDEE_NOT_FOUND') {
      throw createError({
        statusCode: 404,
        statusMessage: 'Attendee not found.'
      })
    }
    if (
      error instanceof Error &&
      error.message === 'ATTENDEE_NOT_REPLACEABLE'
    ) {
      throw createError({
        statusCode: 409,
        statusMessage:
          'Attendee has already checked in, been cancelled, or been replaced.'
      })
    }

    throw error
  }
})

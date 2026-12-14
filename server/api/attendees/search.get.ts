import { createError, getQuery } from 'h3'
import { requireStaff } from '../../utils/auth'
import { findAttendees } from '../../utils/persistence'

export default defineEventHandler(async (event) => {
  requireStaff(event)
  const query = getQuery(event).q
  if (typeof query !== 'string' || query.trim().length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Query parameter q is required.'
    })
  }

  return {
    data: await findAttendees(query)
  }
})

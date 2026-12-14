import { createError, getQuery } from 'h3'
import { searchAttendees } from '../../utils/domain'

export default defineEventHandler((event) => {
  const query = getQuery(event).q
  if (typeof query !== 'string' || query.trim().length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Query parameter q is required.'
    })
  }

  return {
    data: searchAttendees(query)
  }
})

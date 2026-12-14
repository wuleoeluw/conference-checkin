import { createError, getQuery } from 'h3'
import { listSessionUpdates } from '../../utils/domain'

export default defineEventHandler(async (event) => {
  const rawSince = getQuery(event).since
  const since = typeof rawSince === 'string' ? Number.parseInt(rawSince, 10) : 0
  if (Number.isNaN(since) || since < 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'since must be a non-negative integer.'
    })
  }

  return {
    data: listSessionUpdates(since)
  }
})

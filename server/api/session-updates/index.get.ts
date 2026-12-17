import { createError, getQuery } from 'h3'
import { getSessionUpdates } from '../../utils/persistence'

export default defineEventHandler(async (event) => {
  const rawSince = getQuery(event).since
  const since =
    rawSince === undefined
      ? 0
      : typeof rawSince === 'string'
        ? rawSince.trim()
          ? Number(rawSince)
          : Number.NaN
        : Number.NaN
  if (!Number.isSafeInteger(since) || since < 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'since must be a non-negative integer.'
    })
  }

  return {
    data: await getSessionUpdates(since)
  }
})

import { createError, getRouterParam, readBody } from 'h3'
import { requireStaff } from '../../../utils/auth'
import { updateVenueOccupancy } from '../../../utils/persistence'

interface OccupancyBody {
  occupied?: number
}

export default defineEventHandler(async (event) => {
  requireStaff(event)
  const venueId = getRouterParam(event, 'id')
  const body = await readBody<OccupancyBody>(event)
  if (
    !venueId ||
    !Number.isInteger(body?.occupied) ||
    (body.occupied as number) < 0
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: '請提供廳別編號及非負整數人數。'
    })
  }

  try {
    return {
      data: await updateVenueOccupancy(venueId, body.occupied as number)
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'VENUE_NOT_FOUND') {
      throw createError({ statusCode: 404, statusMessage: '找不到此廳別。' })
    }
    if (error instanceof Error && error.message === 'VENUE_OCCUPIED_INVALID') {
      throw createError({
        statusCode: 400,
        statusMessage: '人數不可超過廳別容量。'
      })
    }
    throw error
  }
})

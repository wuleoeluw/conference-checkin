import { getVenueOccupancy } from '../../utils/persistence'

export default defineEventHandler(async () => {
  return {
    data: await getVenueOccupancy()
  }
})

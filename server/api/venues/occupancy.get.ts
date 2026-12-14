import { listVenueOccupancy } from '../../utils/domain'

export default defineEventHandler(() => {
  return {
    data: listVenueOccupancy()
  }
})

import { requireStaff } from '../../utils/auth'
import { listOfflineAttendees } from '../../utils/persistence'

export default defineEventHandler(async (event) => {
  requireStaff(event)
  return {
    data: await listOfflineAttendees(),
    syncedAt: new Date().toISOString()
  }
})

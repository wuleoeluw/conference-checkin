import { clearStaffSession } from '../../utils/auth'

export default defineEventHandler((event) => {
  clearStaffSession(event)
  return { success: true }
})

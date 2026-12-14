import { createError } from 'h3'
import { getStaff } from '../../utils/auth'

export default defineEventHandler((event) => {
  const staff = getStaff(event)
  if (!staff) {
    throw createError({ statusCode: 401, statusMessage: 'Please log in.' })
  }
  return { data: staff }
})

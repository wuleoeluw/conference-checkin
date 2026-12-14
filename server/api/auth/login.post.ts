import { createError, readBody } from 'h3'
import { authenticateStaff, startStaffSession } from '../../utils/auth'

interface LoginBody {
  email?: string
  password?: string
}

export default defineEventHandler(async (event) => {
  const body = await readBody<LoginBody>(event)
  if (!body?.email?.trim() || !body.password) {
    throw createError({
      statusCode: 400,
      statusMessage: 'email and password are required.'
    })
  }
  const staff = await authenticateStaff(body.email, body.password)
  if (!staff) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Invalid email or password.'
    })
  }
  startStaffSession(event, staff)
  return { data: staff }
})

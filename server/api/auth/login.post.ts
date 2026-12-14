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
      statusMessage: '請輸入 Email 與密碼。'
    })
  }
  const staff = await authenticateStaff(body.email, body.password)
  if (!staff) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Email 或密碼不正確，請確認後再試。'
    })
  }
  startStaffSession(event, staff)
  return { data: staff }
})

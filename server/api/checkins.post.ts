import { createError, readBody, setResponseStatus } from 'h3'
import { requireStaff } from '../utils/auth'
import { checkInByRegistrationCode } from '../utils/domain'

interface CheckinBody {
  registrationCode?: string
  channel?: 'qr' | 'name' | 'mobile'
  counterId?: string
}

export default defineEventHandler(async (event) => {
  const staff = requireStaff(event)
  const body = await readBody<CheckinBody>(event)

  if (!body?.registrationCode?.trim()) {
    throw createError({
      statusCode: 400,
      statusMessage: 'registrationCode is required.'
    })
  }

  if (
    body.channel !== 'qr' &&
    body.channel !== 'name' &&
    body.channel !== 'mobile'
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: 'channel must be one of qr, name, mobile.'
    })
  }

  const result = checkInByRegistrationCode({
    registrationCode: body.registrationCode.trim(),
    channel: body.channel,
    counterId: body.counterId || 'counter-unknown',
    operatorId: staff.id
  })

  const statusCode = result.log.result === 'not_found' ? 404 : 200
  setResponseStatus(event, statusCode)

  return {
    data: result
  }
})

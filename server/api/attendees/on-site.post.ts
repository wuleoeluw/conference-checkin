import { createError, readBody } from 'h3'
import { requireStaff } from '../../utils/auth'
import { registerOnSiteAttendee } from '../../utils/persistence'

interface OnSiteAttendeeBody {
  name?: string
  companyName?: string
  mobile?: string
  email?: string | null
}

export default defineEventHandler(async (event) => {
  requireStaff(event)
  const body = await readBody<OnSiteAttendeeBody>(event)

  if (
    !body?.name?.trim() ||
    !body?.companyName?.trim() ||
    !body?.mobile?.trim()
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: 'name, companyName, and mobile are required.'
    })
  }

  const attendee = await registerOnSiteAttendee({
    name: body.name,
    companyName: body.companyName?.trim() || '',
    mobile: body.mobile,
    email: body.email
  })

  return {
    data: attendee
  }
})

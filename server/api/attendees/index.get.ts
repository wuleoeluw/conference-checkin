import { createError, getQuery } from 'h3'
import { requireStaff } from '../../utils/auth'
import { listAttendeeDirectory } from '../../utils/persistence'

export default defineEventHandler(async (event) => {
  const staff = requireStaff(event)
  if (staff.role !== 'admin') {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only admin can access attendee directory.'
    })
  }

  const query = getQuery(event)
  const status =
    query.status === 'registered' ||
    query.status === 'cancelled' ||
    query.status === 'replaced'
      ? query.status
      : undefined
  const checkin =
    query.checkin === 'checked_in' || query.checkin === 'not_checked_in'
      ? query.checkin
      : undefined
  const keyword = typeof query.q === 'string' ? query.q : undefined

  const attendees = await listAttendeeDirectory({
    query: keyword,
    status,
    checkin
  })

  return {
    data: attendees,
    count: attendees.length
  }
})

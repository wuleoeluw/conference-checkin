import type { H3Event } from 'h3'
import { createError, getHeader } from 'h3'

const SESSION_UPDATE_ALLOWED_STAFF_IDS = new Set([
  'staff-001',
  'staff-002',
  'staff-003'
])

export interface AuthStaff {
  id: string
  role: 'admin' | 'staff'
}

export function requireStaff(event: H3Event): AuthStaff {
  const staffId = getHeader(event, 'x-staff-id')
  const roleHeader = getHeader(event, 'x-staff-role')

  if (!staffId || !roleHeader) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Missing x-staff-id or x-staff-role header.'
    })
  }

  if (roleHeader !== 'admin' && roleHeader !== 'staff') {
    throw createError({
      statusCode: 403,
      statusMessage: 'x-staff-role must be admin or staff.'
    })
  }

  return {
    id: staffId,
    role: roleHeader
  }
}

export function requireSessionUpdatePublisher(event: H3Event): AuthStaff {
  const staff = requireStaff(event)
  if (staff.role === 'admin') {
    return staff
  }

  if (!SESSION_UPDATE_ALLOWED_STAFF_IDS.has(staff.id)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only designated staff can publish session updates.'
    })
  }

  return staff
}

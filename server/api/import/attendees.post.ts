import { createError, readBody } from 'h3'
import { requireStaff } from '../../utils/auth'
import { parseAttendeesCsv } from '../../utils/csv'
import { importAttendees } from '../../utils/persistence'

interface ImportAttendeesBody {
  csv?: string
}

export default defineEventHandler(async (event) => {
  const staff = requireStaff(event)
  if (staff.role !== 'admin') {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only admin can import attendee CSV.'
    })
  }

  const body = await readBody<ImportAttendeesBody>(event)
  if (!body?.csv?.trim()) {
    throw createError({
      statusCode: 400,
      statusMessage: 'csv is required.'
    })
  }

  let records
  try {
    records = parseAttendeesCsv(body.csv)
  } catch (error) {
    if (error instanceof Error) {
      throw createError({
        statusCode: 400,
        statusMessage: `Invalid CSV: ${error.message}`
      })
    }

    throw error
  }

  const imported = await importAttendees(records)
  return {
    data: imported,
    count: imported.length
  }
})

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

  try {
    const imported = await importAttendees(records)
    return {
      data: imported,
      count: imported.length,
      created: imported.filter((item) => item.action === 'create').length,
      updated: imported.filter((item) => item.action === 'update').length,
      unchanged: imported.filter((item) => item.action === 'unchanged').length
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('IMPORT_CONFLICT')) {
      throw createError({
        statusCode: 409,
        statusMessage: '匯入資料與既有名單衝突，請先處理預覽錯誤。'
      })
    }
    throw error
  }
})

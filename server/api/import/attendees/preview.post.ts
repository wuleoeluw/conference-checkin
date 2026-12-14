import { createError, readBody } from 'h3'
import { requireStaff } from '../../../utils/auth'
import { parseAttendeesCsv } from '../../../utils/csv'
import { previewAttendeeImport } from '../../../utils/persistence'

interface PreviewImportBody {
  csv?: string
}

export default defineEventHandler(async (event) => {
  const staff = requireStaff(event)
  if (staff.role !== 'admin') {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only admin can preview attendee CSV.'
    })
  }

  const body = await readBody<PreviewImportBody>(event)
  if (!body?.csv?.trim()) {
    throw createError({ statusCode: 400, statusMessage: 'csv is required.' })
  }

  try {
    const records = parseAttendeesCsv(body.csv)
    const preview = await previewAttendeeImport(records)
    return {
      data: preview,
      count: preview.length,
      conflicts: preview.filter((item) => item.action === 'conflict').length
    }
  } catch (error) {
    throw createError({
      statusCode: 400,
      statusMessage: `Invalid CSV: ${
        error instanceof Error ? error.message : 'Unknown CSV error'
      }`
    })
  }
})

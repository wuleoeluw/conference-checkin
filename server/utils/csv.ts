export interface CsvAttendeeRecord {
  registrationCode?: string
  name: string
  companyName: string
  mobile: string
  email?: string | null
}

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replaceAll(' ', '_')
}

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false

  for (let index = 0; index < csvText.length; index += 1) {
    const character = csvText[index]
    if (character === '"') {
      if (quoted && csvText[index + 1] === '"') {
        field += '"'
        index += 1
      } else {
        quoted = !quoted
      }
    } else if (character === ',' && !quoted) {
      row.push(field.trim())
      field = ''
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && csvText[index + 1] === '\n') index += 1
      row.push(field.trim())
      if (row.some((value) => value.length > 0)) rows.push(row)
      row = []
      field = ''
    } else {
      field += character
    }
  }

  if (quoted) throw new Error('CSV_UNCLOSED_QUOTE')
  row.push(field.trim())
  if (row.some((value) => value.length > 0)) rows.push(row)
  return rows
}

export function parseAttendeesCsv(csvText: string): CsvAttendeeRecord[] {
  const rows = parseCsvRows(csvText.replace(/^\uFEFF/, ''))

  if (rows.length < 2) {
    throw new Error('CSV_NEEDS_HEADER_AND_ROWS')
  }

  const headers = rows[0].map(normalizeHeader)
  const nameIndex = headers.findIndex((header) => header === 'name')
  const companyIndex = headers.findIndex((header) => header === 'company_name')
  const mobileIndex = headers.findIndex((header) => header === 'mobile')
  const emailIndex = headers.findIndex((header) => header === 'email')
  const registrationCodeIndex = headers.findIndex(
    (header) => header === 'registration_code'
  )

  if (nameIndex < 0 || companyIndex < 0 || mobileIndex < 0) {
    throw new Error('CSV_MISSING_REQUIRED_HEADERS')
  }

  return rows.slice(1).map((values, lineIndex) => {
    const record = {
      registrationCode:
        registrationCodeIndex >= 0
          ? values[registrationCodeIndex] || undefined
          : undefined,
      name: values[nameIndex],
      companyName: values[companyIndex],
      mobile: values[mobileIndex],
      email: emailIndex >= 0 ? values[emailIndex] || null : null
    }

    if (!record.name || !record.companyName || !record.mobile) {
      throw new Error(`CSV_ROW_INVALID_${lineIndex + 2}`)
    }

    return record
  })
}

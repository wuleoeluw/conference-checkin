interface CsvAttendeeRecord {
  name: string
  companyName: string
  mobile: string
  email?: string | null
}

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replaceAll(' ', '_')
}

export function parseAttendeesCsv(csvText: string): CsvAttendeeRecord[] {
  const lines = csvText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

  if (lines.length < 2) {
    throw new Error('CSV_NEEDS_HEADER_AND_ROWS')
  }

  const headers = lines[0].split(',').map((header) => normalizeHeader(header))
  const nameIndex = headers.findIndex((header) => header === 'name')
  const companyIndex = headers.findIndex((header) => header === 'company_name')
  const mobileIndex = headers.findIndex((header) => header === 'mobile')
  const emailIndex = headers.findIndex((header) => header === 'email')

  if (nameIndex < 0 || companyIndex < 0 || mobileIndex < 0) {
    throw new Error('CSV_MISSING_REQUIRED_HEADERS')
  }

  return lines.slice(1).map((line, lineIndex) => {
    const values = line.split(',').map((value) => value.trim())
    const record = {
      name: values[nameIndex],
      companyName: values[companyIndex],
      mobile: values[mobileIndex],
      email: emailIndex >= 0 ? (values[emailIndex] || null) : null
    }

    if (!record.name || !record.companyName || !record.mobile) {
      throw new Error(`CSV_ROW_INVALID_${lineIndex + 2}`)
    }

    return record
  })
}

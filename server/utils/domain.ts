import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type {
  Attendee,
  AttendeeReplacement,
  CheckinChannel,
  CheckinLog,
  Session,
  SessionUpdate,
  SessionUpdateType,
  Venue
} from '../../shared/types/conference'

interface ReplacementInput {
  originalAttendeeId: string
  name: string
  mobile: string
  email?: string | null
  reason?: string
  staffId: string
}

interface CreateSessionUpdateInput {
  sessionId: string
  updateType: SessionUpdateType
  payload: Record<string, unknown>
  staffId: string
}

interface CreateOnSiteAttendeeInput {
  name: string
  companyName: string
  mobile: string
  email?: string | null
}

interface ListAttendeeFilters {
  query?: string
  status?: Attendee['status']
  checkin?: 'checked_in' | 'not_checked_in'
}

const seedAttendees: Attendee[] = [
  {
    id: 'att-001',
    registrationCode: 'REG-2026-001',
    name: '王小明',
    companyName: '星辰科技',
    mobile: '0911222333',
    email: 'ming.wang@example.com',
    status: 'registered',
    ticketQrCode: 'QR-REG-2026-001',
    checkinAt: null
  },
  {
    id: 'att-002',
    registrationCode: 'REG-2026-002',
    name: '陳怡君',
    companyName: '遠望顧問',
    mobile: '0922444555',
    email: 'yi.chen@example.com',
    status: 'registered',
    ticketQrCode: 'QR-REG-2026-002',
    checkinAt: null
  }
]

const attendees = new Map<string, Attendee>(
  seedAttendees.map((item) => [item.id, { ...item }])
)

const attendeeReplacements: AttendeeReplacement[] = []
const checkinLogs: CheckinLog[] = []

const seedVenues: Venue[] = [
  { id: 'venue-main', name: '主廳', capacity: 800, occupied: 620 },
  { id: 'venue-a', name: 'A 廳', capacity: 300, occupied: 255 },
  { id: 'venue-b', name: 'B 廳', capacity: 150, occupied: 145 },
  { id: 'venue-c', name: 'C 廳', capacity: 150, occupied: 98 }
]

const venues: Venue[] = seedVenues.map((item) => ({ ...item }))

const seedSessions: Session[] = [
  {
    id: 'sess-001',
    title: '2027 產業趨勢關鍵觀察',
    speakerName: '林家豪',
    venueId: 'venue-main',
    startAt: '2027-03-21T09:00:00+08:00',
    endAt: '2027-03-21T10:00:00+08:00',
    status: 'scheduled'
  },
  {
    id: 'sess-002',
    title: 'AI 導入實戰與治理',
    speakerName: '張思涵',
    venueId: 'venue-a',
    startAt: '2027-03-21T10:20:00+08:00',
    endAt: '2027-03-21T11:10:00+08:00',
    status: 'scheduled'
  }
]

const sessions: Session[] = seedSessions.map((item) => ({ ...item }))

const sessionUpdates: SessionUpdate[] = []
let sessionUpdateSequence = 0
const updateBus = new EventEmitter()

function nowIso(): string {
  return new Date().toISOString()
}

function nextAttendeeId(): string {
  const nextNumber = attendees.size + 1
  return `att-${String(nextNumber).padStart(3, '0')}`
}

function nextRegistrationCode(): string {
  const nextNumber = attendees.size + 1
  return `REG-2026-${String(nextNumber).padStart(3, '0')}`
}

export function listSessions(): Session[] {
  return sessions
}

export function listVenueOccupancy(): Array<
  Venue & { status: 'available' | 'near_full' | 'full' }
> {
  return venues.map((venue) => {
    const ratio = venue.capacity === 0 ? 0 : venue.occupied / venue.capacity
    const status =
      ratio >= 1 ? 'full' : ratio >= 0.85 ? 'near_full' : 'available'
    return { ...venue, status }
  })
}

export function updateVenueOccupied(venueId: string, occupied: number) {
  const venue = venues.find((item) => item.id === venueId)
  if (!venue) throw new Error('VENUE_NOT_FOUND')
  if (!Number.isInteger(occupied) || occupied < 0) {
    throw new Error('VENUE_OCCUPIED_INVALID')
  }
  if (occupied > venue.capacity) throw new Error('VENUE_OCCUPIED_INVALID')

  venue.occupied = occupied
  const updated = listVenueOccupancy().find((item) => item.id === venueId)!
  updateBus.emit('venue_update', {
    venue: updated,
    updatedAt: nowIso()
  })
  return updated
}

export function searchAttendees(query: string): Attendee[] {
  const normalized = query.trim()
  if (!normalized) {
    return []
  }

  const byMobileTail = normalized.length <= 4
  return Array.from(attendees.values()).filter((attendee) => {
    const nameMatched = attendee.name.includes(normalized)
    const mobileMatched = byMobileTail
      ? attendee.mobile.endsWith(normalized)
      : attendee.mobile.includes(normalized)
    return (
      nameMatched || mobileMatched || attendee.registrationCode === normalized
    )
  })
}

export function listAttendees(filters: ListAttendeeFilters = {}): Attendee[] {
  const query = filters.query?.trim()
  return Array.from(attendees.values()).filter((attendee) => {
    if (filters.status && attendee.status !== filters.status) return false
    if (filters.checkin === 'checked_in' && !attendee.checkinAt) return false
    if (filters.checkin === 'not_checked_in' && attendee.checkinAt) {
      return false
    }
    if (!query) return true

    return (
      attendee.name.includes(query) ||
      attendee.companyName.includes(query) ||
      attendee.mobile.includes(query) ||
      attendee.registrationCode.includes(query)
    )
  })
}

export function findAttendeeById(attendeeId: string): Attendee | null {
  return attendees.get(attendeeId) ?? null
}

export function createOnSiteAttendee(
  input: CreateOnSiteAttendeeInput
): Attendee {
  const id = nextAttendeeId()
  const registrationCode = nextRegistrationCode()
  const attendee: Attendee = {
    id,
    registrationCode,
    name: input.name.trim(),
    companyName: input.companyName.trim(),
    mobile: input.mobile.trim(),
    email: input.email?.trim() || null,
    status: 'registered',
    ticketQrCode: `QR-${registrationCode}`,
    checkinAt: null
  }
  attendees.set(attendee.id, attendee)
  return attendee
}

export function replaceAttendee(input: ReplacementInput): {
  originalAttendee: Attendee
  replacement: Attendee
  replacementRecord: AttendeeReplacement
} {
  const originalAttendee = attendees.get(input.originalAttendeeId)
  if (!originalAttendee) {
    throw new Error('ATTENDEE_NOT_FOUND')
  }
  if (
    originalAttendee.status !== 'registered' ||
    originalAttendee.checkinAt !== null
  ) {
    throw new Error('ATTENDEE_NOT_REPLACEABLE')
  }

  const replacement = createOnSiteAttendee({
    name: input.name,
    companyName: originalAttendee.companyName,
    mobile: input.mobile,
    email: input.email
  })

  originalAttendee.status = 'replaced'
  const replacementRecord: AttendeeReplacement = {
    id: randomUUID(),
    originalAttendeeId: originalAttendee.id,
    newAttendeeId: replacement.id,
    reason: input.reason ?? null,
    replacedByStaffId: input.staffId,
    replacedAt: nowIso()
  }
  attendeeReplacements.push(replacementRecord)

  return {
    originalAttendee: { ...originalAttendee },
    replacement,
    replacementRecord
  }
}

export function cancelAttendee(attendeeId: string): Attendee {
  const attendee = attendees.get(attendeeId)
  if (!attendee) throw new Error('ATTENDEE_NOT_FOUND')
  if (attendee.status !== 'registered') {
    throw new Error('ATTENDEE_NOT_CANCELLABLE')
  }
  if (attendee.checkinAt) {
    throw new Error('ATTENDEE_ALREADY_CHECKED_IN')
  }
  attendee.status = 'cancelled'
  return { ...attendee }
}

function writeCheckinLog(
  entry: Omit<CheckinLog, 'id' | 'createdAt'>
): CheckinLog {
  const log: CheckinLog = {
    id: randomUUID(),
    createdAt: nowIso(),
    ...entry
  }
  checkinLogs.push(log)
  return log
}

export function checkInByRegistrationCode(params: {
  registrationCode: string
  channel: CheckinChannel
  counterId: string
  operatorId: string
}): { attendee: Attendee | null; log: CheckinLog } {
  const attendee = Array.from(attendees.values()).find(
    (item) =>
      item.registrationCode === params.registrationCode ||
      item.ticketQrCode === params.registrationCode
  )

  if (!attendee) {
    return {
      attendee: null,
      log: writeCheckinLog({
        attendeeId: null,
        channel: params.channel,
        result: 'not_found',
        counterId: params.counterId,
        operatorId: params.operatorId
      })
    }
  }

  if (attendee.checkinAt) {
    return {
      attendee: { ...attendee },
      log: writeCheckinLog({
        attendeeId: attendee.id,
        channel: params.channel,
        result: 'duplicate',
        counterId: params.counterId,
        operatorId: params.operatorId
      })
    }
  }

  if (attendee.status !== 'registered') {
    return {
      attendee: { ...attendee },
      log: writeCheckinLog({
        attendeeId: attendee.id,
        channel: params.channel,
        result: 'not_found',
        counterId: params.counterId,
        operatorId: params.operatorId
      })
    }
  }

  attendee.checkinAt = nowIso()
  return {
    attendee: { ...attendee },
    log: writeCheckinLog({
      attendeeId: attendee.id,
      channel: params.channel,
      result: 'success',
      counterId: params.counterId,
      operatorId: params.operatorId
    })
  }
}

export function listSessionUpdates(since: number): SessionUpdate[] {
  return sessionUpdates.filter((update) => update.id > since)
}

export function createSessionUpdate(
  input: CreateSessionUpdateInput
): SessionUpdate {
  const update: SessionUpdate = {
    id: ++sessionUpdateSequence,
    sessionId: input.sessionId,
    updateType: input.updateType,
    payload: input.payload,
    createdByStaffId: input.staffId,
    createdAt: nowIso()
  }
  sessionUpdates.push(update)

  const relatedSession = sessions.find(
    (session) => session.id === input.sessionId
  )
  if (relatedSession) {
    relatedSession.status =
      input.updateType === 'cancelled' ? 'cancelled' : 'changed'
    if (
      input.updateType === 'room_change' &&
      typeof input.payload.venueId === 'string'
    ) {
      relatedSession.venueId = input.payload.venueId
    }
    if (input.updateType === 'time_change') {
      if (typeof input.payload.startAt === 'string') {
        relatedSession.startAt = input.payload.startAt
      }
      if (typeof input.payload.endAt === 'string') {
        relatedSession.endAt = input.payload.endAt
      }
    }
    if (
      input.updateType === 'speaker_change' &&
      typeof input.payload.speakerName === 'string'
    ) {
      relatedSession.speakerName = input.payload.speakerName
    }
  }

  updateBus.emit('session_update', update)
  return update
}

export function subscribeSessionUpdates(
  listener: (update: SessionUpdate) => void
): () => void {
  updateBus.on('session_update', listener)
  return () => updateBus.off('session_update', listener)
}

export function subscribeVenueUpdates(
  listener: (update: {
    venue: ReturnType<typeof listVenueOccupancy>[number]
    updatedAt: string
  }) => void
): () => void {
  updateBus.on('venue_update', listener)
  return () => updateBus.off('venue_update', listener)
}

export function bulkImportAttendees(
  records: CreateOnSiteAttendeeInput[]
): Attendee[] {
  return records.map((record) => createOnSiteAttendee(record))
}

export function previewImportedAttendees(
  records: Array<{
    registrationCode?: string
    name: string
    companyName: string
    mobile: string
    email?: string | null
  }>
): Array<{
  record: (typeof records)[number]
  action: 'create' | 'update' | 'unchanged' | 'conflict'
  attendee: Attendee | null
  message?: string
}> {
  return records.map((record) => {
    const matches = Array.from(attendees.values()).filter(
      (attendee) =>
        (record.registrationCode &&
          attendee.registrationCode === record.registrationCode) ||
        attendee.mobile === record.mobile
    )
    if (matches.length > 1) {
      return {
        record,
        action: 'conflict',
        attendee: null,
        message: '多筆參加者使用相同手機或報名編號'
      }
    }
    const attendee = matches[0]
    if (!attendee) return { record, action: 'create', attendee: null }
    if (attendee.status !== 'registered') {
      return {
        record,
        action: 'conflict',
        attendee: { ...attendee },
        message: '此參加者已取消或更換，不會自動恢復'
      }
    }
    const unchanged =
      attendee.name === record.name.trim() &&
      attendee.companyName === record.companyName.trim() &&
      attendee.email === (record.email?.trim() || null)
    return {
      record,
      action: unchanged ? 'unchanged' : 'update',
      attendee: { ...attendee }
    }
  })
}

export function syncImportedAttendees(
  records: Array<{
    registrationCode?: string
    name: string
    companyName: string
    mobile: string
    email?: string | null
  }>
): Array<{ attendee: Attendee; action: 'create' | 'update' | 'unchanged' }> {
  const preview = previewImportedAttendees(records)
  if (preview.some((item) => item.action === 'conflict')) {
    throw new Error('IMPORT_CONFLICT')
  }

  return preview.map((item) => {
    if (item.action === 'create') {
      const attendee = createOnSiteAttendee(item.record)
      return { attendee, action: 'create' }
    }
    const attendee = item.attendee!
    const stored = attendees.get(attendee.id)!
    if (item.action === 'update') {
      stored.name = item.record.name.trim()
      stored.companyName = item.record.companyName.trim()
      stored.mobile = item.record.mobile.trim()
      stored.email = item.record.email?.trim() || null
    }
    return {
      attendee: { ...stored },
      action: item.action === 'unchanged' ? 'unchanged' : 'update'
    }
  })
}

export function __resetInMemoryDataForTests(): void {
  attendees.clear()
  for (const attendee of seedAttendees) {
    attendees.set(attendee.id, { ...attendee })
  }

  attendeeReplacements.length = 0
  checkinLogs.length = 0

  venues.length = 0
  for (const venue of seedVenues) {
    venues.push({ ...venue })
  }

  sessions.length = 0
  for (const session of seedSessions) {
    sessions.push({ ...session })
  }

  sessionUpdates.length = 0
  sessionUpdateSequence = 0
}

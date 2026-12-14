import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'

export type AttendeeStatus = 'registered' | 'cancelled' | 'replaced'
export type CheckinChannel = 'qr' | 'name' | 'mobile'
export type CheckinResult = 'success' | 'duplicate' | 'not_found'
export type SessionStatus = 'scheduled' | 'changed' | 'cancelled'
export type SessionUpdateType =
  'room_change' | 'time_change' | 'speaker_change' | 'cancelled' | 'notice'

export interface Attendee {
  id: string
  registrationCode: string
  name: string
  companyName: string
  mobile: string
  email: string | null
  status: AttendeeStatus
  ticketQrCode: string
  checkinAt: string | null
}

export interface AttendeeReplacement {
  id: string
  originalAttendeeId: string
  newAttendeeId: string
  reason: string | null
  replacedByStaffId: string
  replacedAt: string
}

export interface CheckinLog {
  id: string
  attendeeId: string | null
  channel: CheckinChannel
  result: CheckinResult
  counterId: string
  operatorId: string
  createdAt: string
}

export interface Venue {
  id: string
  name: string
  capacity: number
  occupied: number
}

export interface Session {
  id: string
  title: string
  speakerName: string
  venueId: string
  startAt: string
  endAt: string
  status: SessionStatus
}

export interface SessionUpdate {
  id: number
  sessionId: string
  updateType: SessionUpdateType
  payload: Record<string, unknown>
  createdByStaffId: string
  createdAt: string
}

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
  if (originalAttendee.status !== 'registered') {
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

export function bulkImportAttendees(
  records: CreateOnSiteAttendeeInput[]
): Attendee[] {
  return records.map((record) => createOnSiteAttendee(record))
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

import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import type {
  Attendee,
  AttendeeReplacement,
  CheckinChannel,
  CheckinLog,
  Session,
  SessionUpdate,
  SessionUpdateType
} from '../../shared/types/conference'
import {
  bulkImportAttendees,
  cancelAttendee,
  checkInByRegistrationCode,
  createOnSiteAttendee,
  createSessionUpdate,
  listSessionUpdates,
  listSessions,
  listVenueOccupancy,
  replaceAttendee,
  searchAttendees
} from './domain'
import { getPrismaClient, usesPrisma } from './prisma'

interface CreateAttendeeInput {
  name: string
  companyName: string
  mobile: string
  email?: string | null
}

interface ReplaceAttendeeInput {
  originalAttendeeId: string
  name: string
  mobile: string
  email?: string | null
  reason?: string
  staffId: string
}

interface CheckinInput {
  registrationCode: string
  channel: CheckinChannel
  counterId: string
  operatorId: string
}

interface CreateSessionUpdateInput {
  sessionId: string
  updateType: SessionUpdateType
  payload: Record<string, unknown>
  staffId: string
}

function registrationValues(): {
  registrationCode: string
  ticketQrCode: string
} {
  const registrationCode = `REG-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`
  return {
    registrationCode,
    ticketQrCode: `QR-${registrationCode}`
  }
}

function toAttendee(attendee: {
  id: string
  registrationCode: string
  name: string
  companyName: string
  mobile: string
  email: string | null
  status: Attendee['status']
  ticketQrCode: string
  checkinAt: Date | null
}): Attendee {
  return {
    id: attendee.id,
    registrationCode: attendee.registrationCode,
    name: attendee.name,
    companyName: attendee.companyName,
    mobile: attendee.mobile,
    email: attendee.email,
    status: attendee.status,
    ticketQrCode: attendee.ticketQrCode,
    checkinAt: attendee.checkinAt?.toISOString() ?? null
  }
}

function toSessionUpdate(update: {
  id: number
  sessionId: string
  updateType: SessionUpdateType
  payloadJson: Prisma.JsonValue
  createdByStaffId: string
  createdAt: Date
}): SessionUpdate {
  const payload =
    update.payloadJson &&
    typeof update.payloadJson === 'object' &&
    !Array.isArray(update.payloadJson)
      ? (update.payloadJson as Record<string, unknown>)
      : {}

  return {
    id: update.id,
    sessionId: update.sessionId,
    updateType: update.updateType,
    payload,
    createdByStaffId: update.createdByStaffId,
    createdAt: update.createdAt.toISOString()
  }
}

async function ensureStaffUser(staffId: string): Promise<void> {
  await getPrismaClient().staffUser.upsert({
    where: { id: staffId },
    update: {},
    create: {
      id: staffId,
      name: staffId,
      email: `${staffId}@local.invalid`,
      passwordHash: 'not-used-by-header-auth',
      role: 'staff'
    }
  })
}

export async function getSessions(): Promise<Session[]> {
  if (!usesPrisma()) {
    return listSessions()
  }

  const sessions = await getPrismaClient().session.findMany({
    orderBy: { startAt: 'asc' }
  })

  return sessions.map((session) => ({
    id: session.id,
    title: session.title,
    speakerName: session.speakerName,
    venueId: session.venueId,
    startAt: session.startAt.toISOString(),
    endAt: session.endAt.toISOString(),
    status: session.status
  }))
}

export async function getVenueOccupancy(): Promise<
  Array<{
    id: string
    name: string
    capacity: number
    occupied: number
    status: 'available' | 'near_full' | 'full'
  }>
> {
  if (!usesPrisma()) {
    return listVenueOccupancy()
  }

  const venues = await getPrismaClient().venue.findMany({
    orderBy: { name: 'asc' }
  })

  return venues.map((venue) => {
    const ratio = venue.capacity === 0 ? 0 : venue.occupied / venue.capacity
    return {
      id: venue.id,
      name: venue.name,
      capacity: venue.capacity,
      occupied: venue.occupied,
      status: ratio >= 1 ? 'full' : ratio >= 0.85 ? 'near_full' : 'available'
    }
  })
}

export async function findAttendees(query: string): Promise<Attendee[]> {
  if (!usesPrisma()) {
    return searchAttendees(query)
  }

  const normalized = query.trim()
  const attendees = await getPrismaClient().attendee.findMany({
    where: {
      OR: [
        { name: { contains: normalized, mode: 'insensitive' } },
        { mobile: { contains: normalized } },
        { registrationCode: normalized }
      ]
    },
    orderBy: { createdAt: 'asc' }
  })

  return attendees.map(toAttendee)
}

export async function registerOnSiteAttendee(
  input: CreateAttendeeInput
): Promise<Attendee> {
  if (!usesPrisma()) {
    return createOnSiteAttendee(input)
  }

  const { registrationCode, ticketQrCode } = registrationValues()
  const attendee = await getPrismaClient().attendee.create({
    data: {
      ...input,
      name: input.name.trim(),
      companyName: input.companyName.trim(),
      mobile: input.mobile.trim(),
      email: input.email?.trim() || null,
      registrationCode,
      ticketQrCode
    }
  })

  return toAttendee(attendee)
}

export async function importAttendees(
  records: CreateAttendeeInput[]
): Promise<Attendee[]> {
  if (!usesPrisma()) {
    return bulkImportAttendees(records)
  }

  const attendees: Attendee[] = []
  for (const record of records) {
    attendees.push(await registerOnSiteAttendee(record))
  }
  return attendees
}

export async function cancelRegisteredAttendee(
  attendeeId: string
): Promise<Attendee> {
  if (!usesPrisma()) {
    return cancelAttendee(attendeeId)
  }

  const result = await getPrismaClient().attendee.updateMany({
    where: { id: attendeeId, status: 'registered', checkinAt: null },
    data: { status: 'cancelled' }
  })
  if (result.count === 1) {
    return toAttendee(
      await getPrismaClient().attendee.findUniqueOrThrow({
        where: { id: attendeeId }
      })
    )
  }

  const attendee = await getPrismaClient().attendee.findUnique({
    where: { id: attendeeId }
  })
  if (!attendee) throw new Error('ATTENDEE_NOT_FOUND')
  if (attendee.checkinAt) throw new Error('ATTENDEE_ALREADY_CHECKED_IN')
  throw new Error('ATTENDEE_NOT_CANCELLABLE')
}

export async function replaceRegisteredAttendee(
  input: ReplaceAttendeeInput
): Promise<{
  originalAttendee: Attendee
  replacement: Attendee
  replacementRecord: AttendeeReplacement
}> {
  if (!usesPrisma()) {
    return replaceAttendee(input)
  }

  await ensureStaffUser(input.staffId)
  return getPrismaClient().$transaction(async (tx) => {
    const original = await tx.attendee.findUnique({
      where: { id: input.originalAttendeeId }
    })
    if (!original) {
      throw new Error('ATTENDEE_NOT_FOUND')
    }
    if (original.status !== 'registered') {
      throw new Error('ATTENDEE_NOT_REPLACEABLE')
    }

    const { registrationCode, ticketQrCode } = registrationValues()
    const replaced = await tx.attendee.updateMany({
      where: { id: original.id, status: 'registered' },
      data: { status: 'replaced' }
    })
    if (replaced.count !== 1) {
      throw new Error('ATTENDEE_NOT_REPLACEABLE')
    }

    const replacement = await tx.attendee.create({
      data: {
        registrationCode,
        ticketQrCode,
        name: input.name.trim(),
        companyName: original.companyName,
        mobile: input.mobile.trim(),
        email: input.email?.trim() || null
      }
    })
    const originalAttendee = await tx.attendee.findUniqueOrThrow({
      where: { id: original.id }
    })
    const record = await tx.attendeeReplacement.create({
      data: {
        originalAttendeeId: original.id,
        newAttendeeId: replacement.id,
        reason: input.reason ?? null,
        replacedByStaffId: input.staffId
      }
    })

    return {
      originalAttendee: toAttendee(originalAttendee),
      replacement: toAttendee(replacement),
      replacementRecord: {
        id: record.id,
        originalAttendeeId: record.originalAttendeeId,
        newAttendeeId: record.newAttendeeId,
        reason: record.reason,
        replacedByStaffId: record.replacedByStaffId,
        replacedAt: record.replacedAt.toISOString()
      }
    }
  })
}

export async function checkIn(
  input: CheckinInput
): Promise<{ attendee: Attendee | null; log: CheckinLog }> {
  if (!usesPrisma()) {
    return checkInByRegistrationCode(input)
  }

  await ensureStaffUser(input.operatorId)
  return getPrismaClient().$transaction(async (tx) => {
    const attendee = await tx.attendee.findFirst({
      where: {
        OR: [
          { registrationCode: input.registrationCode },
          { ticketQrCode: input.registrationCode }
        ]
      }
    })

    if (!attendee) {
      const log = await tx.checkinLog.create({
        data: {
          channel: input.channel,
          result: 'not_found',
          counterId: input.counterId,
          operatorId: input.operatorId
        }
      })
      return {
        attendee: null,
        log: {
          id: log.id,
          attendeeId: null,
          channel: log.channel,
          result: log.result,
          counterId: log.counterId,
          operatorId: log.operatorId,
          createdAt: log.createdAt.toISOString()
        }
      }
    }

    if (attendee.status !== 'registered') {
      const log = await tx.checkinLog.create({
        data: {
          attendeeId: attendee.id,
          channel: input.channel,
          result: 'not_found',
          counterId: input.counterId,
          operatorId: input.operatorId
        }
      })
      return {
        attendee: toAttendee(attendee),
        log: {
          id: log.id,
          attendeeId: log.attendeeId,
          channel: log.channel,
          result: log.result,
          counterId: log.counterId,
          operatorId: log.operatorId,
          createdAt: log.createdAt.toISOString()
        }
      }
    }

    const checkin = await tx.attendee.updateMany({
      where: { id: attendee.id, checkinAt: null },
      data: { checkinAt: new Date() }
    })
    const result = checkin.count === 1 ? 'success' : 'duplicate'
    const checkedInAttendee = await tx.attendee.findUniqueOrThrow({
      where: { id: attendee.id }
    })
    const log = await tx.checkinLog.create({
      data: {
        attendeeId: attendee.id,
        channel: input.channel,
        result,
        counterId: input.counterId,
        operatorId: input.operatorId
      }
    })

    return {
      attendee: toAttendee(checkedInAttendee),
      log: {
        id: log.id,
        attendeeId: log.attendeeId,
        channel: log.channel,
        result: log.result,
        counterId: log.counterId,
        operatorId: log.operatorId,
        createdAt: log.createdAt.toISOString()
      }
    }
  })
}

export async function getSessionUpdates(
  since: number
): Promise<SessionUpdate[]> {
  if (!usesPrisma()) {
    return listSessionUpdates(since)
  }

  const updates = await getPrismaClient().sessionUpdate.findMany({
    where: { id: { gt: since } },
    orderBy: { id: 'asc' }
  })
  return updates.map(toSessionUpdate)
}

export async function publishSessionUpdate(
  input: CreateSessionUpdateInput
): Promise<SessionUpdate> {
  if (!usesPrisma()) {
    return createSessionUpdate(input)
  }

  await ensureStaffUser(input.staffId)
  return getPrismaClient().$transaction(async (tx) => {
    const sessionPatch: {
      status: 'scheduled' | 'changed' | 'cancelled'
      venueId?: string
      startAt?: Date
      endAt?: Date
      speakerName?: string
    } = {
      status: input.updateType === 'cancelled' ? 'cancelled' : 'changed'
    }

    if (
      input.updateType === 'room_change' &&
      typeof input.payload.venueId === 'string'
    ) {
      sessionPatch.venueId = input.payload.venueId
    }
    if (input.updateType === 'time_change') {
      if (typeof input.payload.startAt === 'string') {
        sessionPatch.startAt = new Date(input.payload.startAt)
      }
      if (typeof input.payload.endAt === 'string') {
        sessionPatch.endAt = new Date(input.payload.endAt)
      }
    }
    if (
      input.updateType === 'speaker_change' &&
      typeof input.payload.speakerName === 'string'
    ) {
      sessionPatch.speakerName = input.payload.speakerName
    }

    const updatedSession = await tx.session.updateMany({
      where: { id: input.sessionId },
      data: sessionPatch
    })
    if (updatedSession.count === 0) {
      throw new Error('SESSION_NOT_FOUND')
    }

    const update = await tx.sessionUpdate.create({
      data: {
        sessionId: input.sessionId,
        updateType: input.updateType,
        payloadJson: input.payload as Prisma.InputJsonObject,
        createdByStaffId: input.staffId
      }
    })
    return toSessionUpdate(update)
  })
}

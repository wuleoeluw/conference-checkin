import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import type {
  Attendee,
  CheckinLog,
  SessionUpdate,
  SessionUpdateType
} from '../../shared/types/conference'
import { getPrismaClient } from '../utils/prisma'

export function registrationValues(): {
  registrationCode: string
  ticketQrCode: string
} {
  const registrationCode = `REG-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`
  return {
    registrationCode,
    ticketQrCode: `QR-${registrationCode}`
  }
}

export function toAttendee(attendee: {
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

export function toCheckinLog(log: {
  id: string
  attendeeId: string | null
  channel: CheckinLog['channel']
  result: CheckinLog['result']
  counterId: string
  operatorId: string
  createdAt: Date
}): CheckinLog {
  return {
    ...log,
    createdAt: log.createdAt.toISOString()
  }
}

export function toSessionUpdate(update: {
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

export async function ensureStaffUser(staffId: string): Promise<void> {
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

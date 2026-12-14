import type {
  Attendee,
  AttendeeReplacement
} from '../../shared/types/conference'
import {
  bulkImportAttendees,
  cancelAttendee,
  createOnSiteAttendee,
  replaceAttendee,
  searchAttendees
} from '../utils/domain'
import { getPrismaClient, usesPrisma } from '../utils/prisma'
import type { CreateAttendeeInput, ReplaceAttendeeInput } from './contracts'
import {
  ensureStaffUser,
  registrationValues,
  toAttendee
} from './prisma-helpers'

export async function findAttendees(query: string): Promise<Attendee[]> {
  if (!usesPrisma()) return searchAttendees(query)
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
  if (!usesPrisma()) return createOnSiteAttendee(input)
  const { registrationCode, ticketQrCode } = registrationValues()
  return toAttendee(
    await getPrismaClient().attendee.create({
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
  )
}

export async function importAttendees(
  records: CreateAttendeeInput[]
): Promise<Attendee[]> {
  if (!usesPrisma()) return bulkImportAttendees(records)
  return Promise.all(records.map(registerOnSiteAttendee))
}

export async function cancelRegisteredAttendee(
  attendeeId: string
): Promise<Attendee> {
  if (!usesPrisma()) return cancelAttendee(attendeeId)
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
  if (!usesPrisma()) return replaceAttendee(input)
  await ensureStaffUser(input.staffId)
  return getPrismaClient().$transaction(async (tx) => {
    const original = await tx.attendee.findUnique({
      where: { id: input.originalAttendeeId }
    })
    if (!original) throw new Error('ATTENDEE_NOT_FOUND')
    if (original.status !== 'registered') {
      throw new Error('ATTENDEE_NOT_REPLACEABLE')
    }
    const { registrationCode, ticketQrCode } = registrationValues()
    const replaced = await tx.attendee.updateMany({
      where: { id: original.id, status: 'registered' },
      data: { status: 'replaced' }
    })
    if (replaced.count !== 1) throw new Error('ATTENDEE_NOT_REPLACEABLE')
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

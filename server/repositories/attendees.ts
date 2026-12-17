import type {
  Attendee,
  AttendeeReplacement,
  OfflineAttendee
} from '../../shared/types/conference'
import {
  cancelAttendee,
  createOnSiteAttendee,
  findAttendeeById,
  listAttendees,
  previewImportedAttendees,
  replaceAttendee,
  searchAttendees,
  syncImportedAttendees
} from '../utils/domain'
import { getPrismaClient, usesPrisma } from '../utils/prisma'
import type {
  CreateAttendeeInput,
  ImportPreviewItem,
  ListAttendeeFilters,
  ReplaceAttendeeInput
} from './contracts'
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

export async function listOfflineAttendees(): Promise<OfflineAttendee[]> {
  if (!usesPrisma()) {
    return listAttendees({ status: 'registered' }).map((attendee) => ({
      registrationCode: attendee.registrationCode,
      name: attendee.name,
      companyName: attendee.companyName,
      mobileLast3: attendee.mobile.replace(/\D/g, '').slice(-3)
    }))
  }

  const attendees = await getPrismaClient().attendee.findMany({
    where: { status: 'registered' },
    select: {
      registrationCode: true,
      name: true,
      companyName: true,
      mobile: true
    },
    orderBy: { createdAt: 'asc' }
  })
  return attendees.map((attendee) => ({
    registrationCode: attendee.registrationCode,
    name: attendee.name,
    companyName: attendee.companyName,
    mobileLast3: attendee.mobile.replace(/\D/g, '').slice(-3)
  }))
}

export async function findAttendee(
  attendeeId: string
): Promise<Attendee | null> {
  if (!usesPrisma()) return findAttendeeById(attendeeId)
  const attendee = await getPrismaClient().attendee.findUnique({
    where: { id: attendeeId }
  })
  return attendee ? toAttendee(attendee) : null
}

export async function listAttendeeDirectory(
  filters: ListAttendeeFilters
): Promise<Attendee[]> {
  if (!usesPrisma()) return listAttendees(filters)

  const query = filters.query?.trim()
  const attendees = await getPrismaClient().attendee.findMany({
    where: {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.checkin === 'checked_in' ? { checkinAt: { not: null } } : {}),
      ...(filters.checkin === 'not_checked_in' ? { checkinAt: null } : {}),
      ...(query
        ? {
            OR: [
              { name: { contains: query, mode: 'insensitive' } },
              { companyName: { contains: query, mode: 'insensitive' } },
              { mobile: { contains: query } },
              { registrationCode: { contains: query } }
            ]
          }
        : {})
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

export async function importAttendees(records: CreateAttendeeInput[]): Promise<
  Array<{
    attendee: Attendee
    action: 'create' | 'update' | 'unchanged'
  }>
> {
  if (!usesPrisma()) return syncImportedAttendees(records)

  const preview = await previewAttendeeImport(records)
  const conflict = preview.find((item) => item.action === 'conflict')
  if (conflict) throw new Error(`IMPORT_CONFLICT:${conflict.message}`)

  return getPrismaClient().$transaction(async (tx) => {
    const imported = []
    for (const item of preview) {
      if (item.action === 'unchanged') {
        imported.push({
          attendee: item.attendee!,
          action: 'unchanged' as const
        })
        continue
      }
      if (item.action === 'create') {
        const values = registrationValues()
        const attendee = await tx.attendee.create({
          data: {
            registrationCode:
              item.record.registrationCode || values.registrationCode,
            ticketQrCode: item.record.registrationCode
              ? `QR-${item.record.registrationCode}`
              : values.ticketQrCode,
            name: item.record.name.trim(),
            companyName: item.record.companyName.trim(),
            mobile: item.record.mobile.trim(),
            email: item.record.email?.trim() || null
          }
        })
        imported.push({
          attendee: toAttendee(attendee),
          action: 'create' as const
        })
        continue
      }
      const attendee = await tx.attendee.update({
        where: { id: item.attendee!.id },
        data: {
          name: item.record.name.trim(),
          companyName: item.record.companyName.trim(),
          mobile: item.record.mobile.trim(),
          email: item.record.email?.trim() || null
        }
      })
      imported.push({
        attendee: toAttendee(attendee),
        action: 'update' as const
      })
    }
    return imported
  })
}

export async function previewAttendeeImport(
  records: CreateAttendeeInput[]
): Promise<ImportPreviewItem[]> {
  if (!usesPrisma()) return previewImportedAttendees(records)

  const items: ImportPreviewItem[] = []
  for (const record of records) {
    const candidates = await getPrismaClient().attendee.findMany({
      where: {
        OR: [
          ...(record.registrationCode
            ? [{ registrationCode: record.registrationCode }]
            : []),
          { mobile: record.mobile }
        ]
      }
    })
    if (candidates.length > 1) {
      items.push({
        record,
        action: 'conflict',
        attendee: null,
        message: '多筆參加者使用相同手機或報名編號'
      })
      continue
    }
    const attendee = candidates[0]
    if (!attendee) {
      items.push({ record, action: 'create', attendee: null })
      continue
    }
    const mapped = toAttendee(attendee)
    if (attendee.status !== 'registered') {
      items.push({
        record,
        action: 'conflict',
        attendee: mapped,
        message: '此參加者已取消或更換，不會自動恢復'
      })
      continue
    }
    const unchanged =
      attendee.name === record.name.trim() &&
      attendee.companyName === record.companyName.trim() &&
      attendee.email === (record.email?.trim() || null)
    items.push({
      record,
      action: unchanged ? 'unchanged' : 'update',
      attendee: mapped
    })
  }
  return items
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
    if (original.status !== 'registered' || original.checkinAt !== null) {
      throw new Error('ATTENDEE_NOT_REPLACEABLE')
    }
    const { registrationCode, ticketQrCode } = registrationValues()
    const replaced = await tx.attendee.updateMany({
      where: {
        id: original.id,
        status: 'registered',
        checkinAt: null
      },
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

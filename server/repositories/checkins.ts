import type { Attendee, CheckinLog } from '../../shared/types/conference'
import { checkInByRegistrationCode } from '../utils/domain'
import { getPrismaClient, usesPrisma } from '../utils/prisma'
import type { CheckinInput } from './contracts'
import { ensureStaffUser, toAttendee, toCheckinLog } from './prisma-helpers'

export async function checkIn(
  input: CheckinInput
): Promise<{ attendee: Attendee | null; log: CheckinLog }> {
  if (!usesPrisma()) return checkInByRegistrationCode(input)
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
      return {
        attendee: null,
        log: toCheckinLog(
          await tx.checkinLog.create({
            data: {
              channel: input.channel,
              result: 'not_found',
              counterId: input.counterId,
              operatorId: input.operatorId
            }
          })
        )
      }
    }

    if (attendee.status !== 'registered') {
      return {
        attendee: toAttendee(attendee),
        log: toCheckinLog(
          await tx.checkinLog.create({
            data: {
              attendeeId: attendee.id,
              channel: input.channel,
              result: 'not_found',
              counterId: input.counterId,
              operatorId: input.operatorId
            }
          })
        )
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
      log: toCheckinLog(log)
    }
  })
}

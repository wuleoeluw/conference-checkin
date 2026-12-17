import { spawn, type ChildProcess } from 'node:child_process'
import { afterAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import {
  cancelRegisteredAttendee,
  getSessionUpdates,
  importAttendees,
  publishSessionUpdate,
  replaceRegisteredAttendee
} from '../server/utils/persistence'
import { checkIn } from '../server/repositories/checkins'
import { hashPassword } from '../server/utils/password'

const enabled =
  process.env.RUN_PRISMA_INTEGRATION === 'true' &&
  Boolean(process.env.POSTGRES_PRISMA_URL)
const apiPort = 3218
const apiBaseUrl = `http://127.0.0.1:${apiPort}`
let apiServer: ChildProcess | undefined

async function withPrismaMode<T>(task: () => Promise<T>): Promise<T> {
  const previousPersistenceMode = process.env.PERSISTENCE_MODE
  process.env.PERSISTENCE_MODE = 'prisma'
  try {
    return await task()
  } finally {
    if (previousPersistenceMode === undefined) {
      delete process.env.PERSISTENCE_MODE
    } else {
      process.env.PERSISTENCE_MODE = previousPersistenceMode
    }
  }
}

async function waitForApiServer(): Promise<void> {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${apiBaseUrl}/api/sessions`)
      if (response.ok) return
    } catch {
      // The API server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error('Prisma-backed Nuxt API server did not start in 60 seconds')
}

async function apiRequest(
  path: string,
  options: { method?: string; cookie?: string; body?: unknown } = {}
): Promise<{ response: Response; data: unknown }> {
  const headers: Record<string, string> = {}
  if (options.cookie) headers.cookie = options.cookie
  if (options.body !== undefined) headers['content-type'] = 'application/json'
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: options.method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  })
  return { response, data: (await response.json()) as unknown }
}

describe.skipIf(!enabled)('Prisma check-in integration', () => {
  const prisma = new PrismaClient()

  afterAll(async () => {
    apiServer?.kill('SIGTERM')
    await prisma.$disconnect()
  })

  it('keeps API check-in responses and PostgreSQL audit state consistent under concurrency', async () => {
    const operatorSuffix = crypto.randomUUID()
    const operators = [1, 2].map((counter) => ({
      id: `prisma-api-${operatorSuffix}-${counter}`,
      name: `Prisma API Counter ${counter}`,
      email: `prisma-api-${operatorSuffix}-${counter}@local.invalid`,
      passwordHash: hashPassword('integration-password', `api-test-${counter}`)
    }))
    await prisma.staffUser.createMany({ data: operators })

    apiServer = spawn(
      'pnpm',
      ['exec', 'nuxt', 'dev', '--port', String(apiPort), '--host', '127.0.0.1'],
      {
        cwd: process.cwd(),
        stdio: 'ignore',
        env: {
          ...process.env,
          PERSISTENCE_MODE: 'prisma',
          AUTH_SESSION_SECRET: 'prisma-api-integration-session-secret'
        }
      }
    )

    let attendeeId: string | undefined
    try {
      await waitForApiServer()
      const cookies = await Promise.all(
        operators.map(async (operator) => {
          const login = await apiRequest('/api/auth/login', {
            method: 'POST',
            body: {
              email: operator.email,
              password: 'integration-password'
            }
          })
          expect(login.response.status).toBe(200)
          const setCookie = login.response.headers.get('set-cookie')
          if (!setCookie)
            throw new Error('Login did not return a session cookie')
          return setCookie.split(';', 1)[0]
        })
      )

      const registration = await apiRequest('/api/attendees/on-site', {
        method: 'POST',
        cookie: cookies[0],
        body: {
          name: 'Prisma API Concurrency Test',
          companyName: 'CI',
          mobile: `09${Date.now().toString().slice(-8)}`
        }
      })
      expect(registration.response.status).toBe(200)
      const attendee = (
        registration.data as {
          data: { id: string; registrationCode: string }
        }
      ).data
      attendeeId = attendee.id

      const responses = await Promise.all(
        Array.from({ length: 8 }, (_, index) =>
          apiRequest('/api/checkins', {
            method: 'POST',
            cookie: cookies[index % cookies.length],
            body: {
              registrationCode: attendee.registrationCode,
              channel: 'qr'
            }
          })
        )
      )
      const logs = responses.map(
        ({ data }) =>
          (
            data as {
              data: { log: { id: string; result: string }; attendee: unknown }
            }
          ).data.log
      )
      expect(responses.every(({ response }) => response.status === 200)).toBe(
        true
      )
      expect(logs.filter((log) => log.result === 'success')).toHaveLength(1)
      expect(logs.filter((log) => log.result === 'duplicate')).toHaveLength(7)
      expect(new Set(logs.map((log) => log.id)).size).toBe(8)

      const [storedAttendee, storedLogs] = await Promise.all([
        prisma.attendee.findUniqueOrThrow({ where: { id: attendee.id } }),
        prisma.checkinLog.findMany({ where: { attendeeId: attendee.id } })
      ])
      expect(storedAttendee.checkinAt).not.toBeNull()
      expect(storedLogs).toHaveLength(8)
      expect(storedLogs.map((log) => log.result).sort()).toEqual([
        'duplicate',
        'duplicate',
        'duplicate',
        'duplicate',
        'duplicate',
        'duplicate',
        'duplicate',
        'success'
      ])
      expect(new Set(storedLogs.map((log) => log.counterId))).toEqual(
        new Set(['counter-1', 'counter-2'])
      )
    } finally {
      apiServer?.kill('SIGTERM')
      apiServer = undefined
      if (attendeeId) {
        await prisma.checkinLog.deleteMany({ where: { attendeeId } })
        await prisma.attendee.delete({ where: { id: attendeeId } })
      }
      await prisma.staffUser.deleteMany({
        where: { id: { in: operators.map((operator) => operator.id) } }
      })
    }
  }, 90_000)

  it('records one successful check-in and duplicate audit results under concurrency', async () => {
    const previousPersistenceMode = process.env.PERSISTENCE_MODE
    const attendee = await prisma.attendee.create({
      data: {
        registrationCode: `TEST-${crypto.randomUUID()}`,
        ticketQrCode: `QR-TEST-${crypto.randomUUID()}`,
        name: 'Concurrency Test',
        companyName: 'CI',
        mobile: `09${Date.now().toString().slice(-8)}`
      }
    })

    process.env.PERSISTENCE_MODE = 'prisma'
    try {
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, index) =>
          checkIn({
            registrationCode: attendee.registrationCode,
            channel: 'qr',
            counterId: `counter-${index + 1}`,
            operatorId: `integration-staff-${index + 1}`
          })
        )
      )
      expect(
        results.filter((result) => result.log.result === 'success')
      ).toHaveLength(1)
      expect(
        results.filter((result) => result.log.result === 'duplicate')
      ).toHaveLength(7)
      expect(new Set(results.map((result) => result.log.id)).size).toBe(8)

      const [checkedInAttendee, auditLogs] = await Promise.all([
        prisma.attendee.findUniqueOrThrow({ where: { id: attendee.id } }),
        prisma.checkinLog.findMany({ where: { attendeeId: attendee.id } })
      ])
      expect(checkedInAttendee.checkinAt).not.toBeNull()
      expect(auditLogs.map((log) => log.result).sort()).toEqual([
        'duplicate',
        'duplicate',
        'duplicate',
        'duplicate',
        'duplicate',
        'duplicate',
        'duplicate',
        'success'
      ])
    } finally {
      await prisma.checkinLog.deleteMany({
        where: { attendeeId: attendee.id }
      })
      await prisma.attendee.delete({ where: { id: attendee.id } })
      await prisma.staffUser.deleteMany({
        where: {
          id: {
            in: Array.from(
              { length: 8 },
              (_, index) => `integration-staff-${index + 1}`
            )
          }
        }
      })
      if (previousPersistenceMode === undefined) {
        delete process.env.PERSISTENCE_MODE
      } else {
        process.env.PERSISTENCE_MODE = previousPersistenceMode
      }
    }
  })

  it('rolls back all import writes if a later record violates a unique constraint', async () => {
    await withPrismaMode(async () => {
      const suffix = crypto.randomUUID()
      const collisionCode = `IMPORT-${suffix}`
      const existing = await prisma.attendee.create({
        data: {
          registrationCode: `EXISTING-${suffix}`,
          ticketQrCode: `QR-EXISTING-${suffix}`,
          name: 'Before Import',
          companyName: 'CI',
          mobile: `09${Date.now().toString().slice(-8)}`
        }
      })

      try {
        await expect(
          importAttendees([
            {
              name: 'Updated By Import',
              companyName: 'CI Updated',
              mobile: existing.mobile
            },
            {
              registrationCode: collisionCode,
              name: 'First Duplicate',
              companyName: 'CI',
              mobile: `09${(Date.now() + 1).toString().slice(-8)}`
            },
            {
              registrationCode: collisionCode,
              name: 'Second Duplicate',
              companyName: 'CI',
              mobile: `09${(Date.now() + 2).toString().slice(-8)}`
            }
          ])
        ).rejects.toThrow()

        const [storedExisting, partialImports] = await Promise.all([
          prisma.attendee.findUniqueOrThrow({ where: { id: existing.id } }),
          prisma.attendee.findMany({
            where: { registrationCode: collisionCode }
          })
        ])
        expect(storedExisting.name).toBe('Before Import')
        expect(storedExisting.companyName).toBe('CI')
        expect(partialImports).toHaveLength(0)
      } finally {
        await prisma.attendee.delete({ where: { id: existing.id } })
      }
    })
  })

  it('persists a replacement together with its original, replacement, and staff record', async () => {
    await withPrismaMode(async () => {
      const suffix = crypto.randomUUID()
      const staffId = `replacement-test-${suffix}`
      const original = await prisma.attendee.create({
        data: {
          registrationCode: `ORIGINAL-${suffix}`,
          ticketQrCode: `QR-ORIGINAL-${suffix}`,
          name: 'Original Attendee',
          companyName: 'CI',
          mobile: `09${Date.now().toString().slice(-8)}`
        }
      })

      let replacementId: string | undefined
      try {
        const result = await replaceRegisteredAttendee({
          originalAttendeeId: original.id,
          name: 'Replacement Attendee',
          mobile: `09${(Date.now() + 1).toString().slice(-8)}`,
          email: 'replacement@local.invalid',
          reason: 'Unable to attend',
          staffId
        })
        replacementId = result.replacement.id

        const [storedOriginal, storedReplacement, storedRecord] =
          await Promise.all([
            prisma.attendee.findUniqueOrThrow({ where: { id: original.id } }),
            prisma.attendee.findUniqueOrThrow({
              where: { id: result.replacement.id }
            }),
            prisma.attendeeReplacement.findUniqueOrThrow({
              where: { originalAttendeeId: original.id }
            })
          ])
        expect(storedOriginal.status).toBe('replaced')
        expect(storedReplacement.status).toBe('registered')
        expect(storedReplacement.name).toBe('Replacement Attendee')
        expect(storedRecord.newAttendeeId).toBe(storedReplacement.id)
        expect(storedRecord.reason).toBe('Unable to attend')
        expect(storedRecord.replacedByStaffId).toBe(staffId)
        expect(result.replacementRecord.id).toBe(storedRecord.id)
      } finally {
        const replacementRecord = await prisma.attendeeReplacement.findUnique({
          where: { originalAttendeeId: original.id }
        })
        if (replacementRecord) {
          await prisma.attendeeReplacement.delete({
            where: { id: replacementRecord.id }
          })
          replacementId = replacementRecord.newAttendeeId
        }
        if (replacementId) {
          await prisma.attendee.deleteMany({ where: { id: replacementId } })
        }
        await prisma.attendee.deleteMany({
          where: { id: original.id }
        })
        await prisma.staffUser.deleteMany({ where: { id: staffId } })
      }
    })
  })

  it('persists cancellation status and rejects a second cancellation', async () => {
    await withPrismaMode(async () => {
      const attendee = await prisma.attendee.create({
        data: {
          registrationCode: `CANCEL-${crypto.randomUUID()}`,
          ticketQrCode: `QR-CANCEL-${crypto.randomUUID()}`,
          name: 'Cancellation Test',
          companyName: 'CI',
          mobile: `09${Date.now().toString().slice(-8)}`
        }
      })

      try {
        const cancelled = await cancelRegisteredAttendee(attendee.id)
        expect(cancelled.status).toBe('cancelled')
        await expect(cancelRegisteredAttendee(attendee.id)).rejects.toThrow(
          'ATTENDEE_NOT_CANCELLABLE'
        )
        const stored = await prisma.attendee.findUniqueOrThrow({
          where: { id: attendee.id }
        })
        expect(stored.status).toBe('cancelled')
      } finally {
        await prisma.attendee.delete({ where: { id: attendee.id } })
      }
    })
  })

  it('publishes a session change with matching persisted session and event data', async () => {
    await withPrismaMode(async () => {
      const suffix = crypto.randomUUID()
      const staffId = `session-update-test-${suffix}`
      const [originalVenue, updatedVenue] = await Promise.all([
        prisma.venue.create({
          data: { name: `Original Venue ${suffix}`, capacity: 30 }
        }),
        prisma.venue.create({
          data: { name: `Updated Venue ${suffix}`, capacity: 40 }
        })
      ])
      const session = await prisma.session.create({
        data: {
          title: `Prisma Update Test ${suffix}`,
          speakerName: 'Test Speaker',
          venueId: originalVenue.id,
          startAt: new Date('2027-01-01T10:00:00.000Z'),
          endAt: new Date('2027-01-01T11:00:00.000Z')
        }
      })

      try {
        const update = await publishSessionUpdate({
          sessionId: session.id,
          updateType: 'room_change',
          payload: { venueId: updatedVenue.id },
          staffId
        })
        const [storedSession, storedEvent, listedEvents] = await Promise.all([
          prisma.session.findUniqueOrThrow({ where: { id: session.id } }),
          prisma.sessionUpdate.findUniqueOrThrow({
            where: { id: update.id }
          }),
          getSessionUpdates(update.id - 1)
        ])

        expect(storedSession.status).toBe('changed')
        expect(storedSession.venueId).toBe(updatedVenue.id)
        expect(storedEvent.sessionId).toBe(storedSession.id)
        expect(storedEvent.updateType).toBe('room_change')
        expect(storedEvent.payloadJson).toEqual({ venueId: updatedVenue.id })
        expect(storedEvent.createdByStaffId).toBe(staffId)
        expect(listedEvents).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              id: update.id,
              sessionId: storedSession.id,
              updateType: 'room_change',
              payload: { venueId: updatedVenue.id },
              createdByStaffId: staffId
            })
          ])
        )
      } finally {
        await prisma.sessionUpdate.deleteMany({
          where: { sessionId: session.id }
        })
        await prisma.session.delete({ where: { id: session.id } })
        await prisma.venue.deleteMany({
          where: { id: { in: [originalVenue.id, updatedVenue.id] } }
        })
        await prisma.staffUser.deleteMany({ where: { id: staffId } })
      }
    })
  })

  it('persists time, speaker, and cancellation updates with their events', async () => {
    await withPrismaMode(async () => {
      const suffix = crypto.randomUUID()
      const staffId = `session-update-details-${suffix}`
      const venue = await prisma.venue.create({
        data: { name: `Update Details Venue ${suffix}`, capacity: 30 }
      })
      const session = await prisma.session.create({
        data: {
          title: `Prisma Update Details ${suffix}`,
          speakerName: 'Original Speaker',
          venueId: venue.id,
          startAt: new Date('2027-01-01T10:00:00.000Z'),
          endAt: new Date('2027-01-01T11:00:00.000Z')
        }
      })

      try {
        const timeChange = await publishSessionUpdate({
          sessionId: session.id,
          updateType: 'time_change',
          payload: {
            startAt: '2027-01-01T12:00:00.000Z',
            endAt: '2027-01-01T13:00:00.000Z'
          },
          staffId
        })
        const speakerChange = await publishSessionUpdate({
          sessionId: session.id,
          updateType: 'speaker_change',
          payload: { speakerName: 'Updated Speaker' },
          staffId
        })
        const cancellation = await publishSessionUpdate({
          sessionId: session.id,
          updateType: 'cancelled',
          payload: {},
          staffId
        })

        const [storedSession, storedEvents, listedEvents] = await Promise.all([
          prisma.session.findUniqueOrThrow({ where: { id: session.id } }),
          prisma.sessionUpdate.findMany({
            where: { sessionId: session.id },
            orderBy: { id: 'asc' }
          }),
          getSessionUpdates(timeChange.id - 1)
        ])

        expect(storedSession.status).toBe('cancelled')
        expect(storedSession.startAt.toISOString()).toBe(
          '2027-01-01T12:00:00.000Z'
        )
        expect(storedSession.endAt.toISOString()).toBe(
          '2027-01-01T13:00:00.000Z'
        )
        expect(storedSession.speakerName).toBe('Updated Speaker')
        expect(storedEvents).toHaveLength(3)
        expect(storedEvents).toEqual([
          expect.objectContaining({
            id: timeChange.id,
            updateType: 'time_change',
            payloadJson: {
              startAt: '2027-01-01T12:00:00.000Z',
              endAt: '2027-01-01T13:00:00.000Z'
            },
            createdByStaffId: staffId
          }),
          expect.objectContaining({
            id: speakerChange.id,
            updateType: 'speaker_change',
            payloadJson: { speakerName: 'Updated Speaker' },
            createdByStaffId: staffId
          }),
          expect.objectContaining({
            id: cancellation.id,
            updateType: 'cancelled',
            payloadJson: {},
            createdByStaffId: staffId
          })
        ])
        expect(
          listedEvents.filter((event) => event.sessionId === session.id)
        ).toEqual([
          expect.objectContaining({
            id: timeChange.id,
            updateType: 'time_change',
            payload: {
              startAt: '2027-01-01T12:00:00.000Z',
              endAt: '2027-01-01T13:00:00.000Z'
            },
            createdByStaffId: staffId
          }),
          expect.objectContaining({
            id: speakerChange.id,
            updateType: 'speaker_change',
            payload: { speakerName: 'Updated Speaker' },
            createdByStaffId: staffId
          }),
          expect.objectContaining({
            id: cancellation.id,
            updateType: 'cancelled',
            payload: {},
            createdByStaffId: staffId
          })
        ])
      } finally {
        await prisma.sessionUpdate.deleteMany({
          where: { sessionId: session.id }
        })
        await prisma.session.delete({ where: { id: session.id } })
        await prisma.venue.delete({ where: { id: venue.id } })
        await prisma.staffUser.deleteMany({ where: { id: staffId } })
      }
    })
  })

  it('does not persist session changes or events when publishing fails', async () => {
    await withPrismaMode(async () => {
      const suffix = crypto.randomUUID()
      const staffId = `session-update-failure-${suffix}`
      const venue = await prisma.venue.create({
        data: { name: `Update Failure Venue ${suffix}`, capacity: 30 }
      })
      const session = await prisma.session.create({
        data: {
          title: `Prisma Update Failure ${suffix}`,
          speakerName: 'Original Speaker',
          venueId: venue.id,
          startAt: new Date('2027-01-01T10:00:00.000Z'),
          endAt: new Date('2027-01-01T11:00:00.000Z')
        }
      })
      const missingSessionId = crypto.randomUUID()

      try {
        await expect(
          publishSessionUpdate({
            sessionId: missingSessionId,
            updateType: 'speaker_change',
            payload: { speakerName: 'Never Applied' },
            staffId
          })
        ).rejects.toThrow('SESSION_NOT_FOUND')

        await expect(
          publishSessionUpdate({
            sessionId: session.id,
            updateType: 'room_change',
            payload: { venueId: crypto.randomUUID() },
            staffId
          })
        ).rejects.toThrow()

        const [storedSession, sessionEvents, staffEvents] = await Promise.all([
          prisma.session.findUniqueOrThrow({ where: { id: session.id } }),
          prisma.sessionUpdate.findMany({
            where: { sessionId: session.id }
          }),
          prisma.sessionUpdate.findMany({
            where: { createdByStaffId: staffId }
          })
        ])

        expect(storedSession.status).toBe('scheduled')
        expect(storedSession.venueId).toBe(venue.id)
        expect(storedSession.speakerName).toBe('Original Speaker')
        expect(storedSession.startAt.toISOString()).toBe(
          '2027-01-01T10:00:00.000Z'
        )
        expect(storedSession.endAt.toISOString()).toBe(
          '2027-01-01T11:00:00.000Z'
        )
        expect(sessionEvents).toHaveLength(0)
        expect(staffEvents).toHaveLength(0)
      } finally {
        await prisma.sessionUpdate.deleteMany({
          where: { sessionId: session.id }
        })
        await prisma.session.delete({ where: { id: session.id } })
        await prisma.venue.delete({ where: { id: venue.id } })
        await prisma.staffUser.deleteMany({ where: { id: staffId } })
      }
    })
  })
})

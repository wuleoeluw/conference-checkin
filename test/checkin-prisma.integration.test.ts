import { spawn, type ChildProcess } from 'node:child_process'
import { afterAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { checkIn } from '../server/repositories/checkins'
import { hashPassword } from '../server/utils/password'

const enabled =
  process.env.RUN_PRISMA_INTEGRATION === 'true' &&
  Boolean(process.env.POSTGRES_PRISMA_URL)
const apiPort = 3218
const apiBaseUrl = `http://127.0.0.1:${apiPort}`
let apiServer: ChildProcess | undefined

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
})

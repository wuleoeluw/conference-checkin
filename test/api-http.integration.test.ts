import { spawn, type ChildProcess } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { existsSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const port = 3217
const baseUrl = `http://127.0.0.1:${port}`
let server: ChildProcess
const startsInPreviewMode =
  process.env.CI === 'true' || process.env.NUXT_API_TEST_MODE === 'preview'
const sessionSecret =
  process.env.AUTH_SESSION_SECRET || 'local-development-session-secret'

async function runCommand(command: string, args: string[]): Promise<void> {
  const task = spawn(command, args, {
    cwd: process.cwd(),
    stdio: 'ignore'
  })

  await new Promise<void>((resolve, reject) => {
    task.once('error', reject)
    task.once('exit', (code) => {
      if (code === 0) {
        resolve()
        return
      }
      reject(
        new Error(`Command failed: ${command} ${args.join(' ')} (exit ${code})`)
      )
    })
  })
}

async function waitForServer(): Promise<void> {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/api/sessions`)
      if (response.ok) return
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error('Nuxt API server did not start within 60 seconds')
}

function sessionCookie(response: Response): string {
  const setCookie = response.headers.get('set-cookie')
  if (!setCookie) throw new Error('Login response did not set a session cookie')
  return setCookie.split(';', 1)[0]
}

function signSession(value: string): string {
  return createHmac('sha256', sessionSecret).update(value).digest('base64url')
}

function forgedSessionCookie(staff: {
  id: string
  name: string
  role: 'admin' | 'staff'
}): string {
  const payload = Buffer.from(
    JSON.stringify({
      ...staff,
      expiresAt: Date.now() + 60 * 60 * 1000
    })
  ).toString('base64url')
  return `conference_staff_session=${payload}.${signSession(payload)}`
}

function expiredSessionCookie(): string {
  const payload = Buffer.from(
    JSON.stringify({
      id: 'staff-001',
      name: 'Staff 001',
      role: 'staff',
      expiresAt: Date.now() - 1
    })
  ).toString('base64url')
  return `conference_staff_session=${payload}.${signSession(payload)}`
}

async function loginAs(
  credentials: { email: string; password: string } = {
    email: 'staff-001@local.invalid',
    password: 'staff1234'
  }
): Promise<string> {
  const login = await jsonRequest('/api/auth/login', {
    method: 'POST',
    body: credentials
  })
  expect(login.response.status).toBe(200)
  return sessionCookie(login.response)
}

async function jsonRequest(
  path: string,
  options: {
    method?: string
    cookie?: string
    body?: unknown
  } = {}
) {
  const headers: Record<string, string> = {}
  if (options.cookie) headers.cookie = options.cookie
  if (options.body !== undefined) headers['content-type'] = 'application/json'

  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  })
  const data = (await response.json()) as unknown
  return { response, data }
}

describe.sequential('existing HTTP APIs', () => {
  beforeAll(async () => {
    const commandArgs = startsInPreviewMode
      ? ['exec', 'nuxt', 'preview']
      : ['exec', 'nuxt', 'dev']

    if (
      startsInPreviewMode &&
      !existsSync(`${process.cwd()}/.output/server/index.mjs`)
    ) {
      await runCommand('pnpm', ['exec', 'nuxt', 'build'])
    }

    server = spawn(
      'pnpm',
      [...commandArgs, '--port', String(port), '--host', '127.0.0.1'],
      { cwd: process.cwd(), stdio: 'ignore' }
    )
    await waitForServer()
  }, 70_000)

  afterAll(() => {
    if (server?.pid) server.kill('SIGTERM')
  })

  it('serves public sessions and venue occupancy', async () => {
    const sessions = await jsonRequest('/api/sessions')
    expect(sessions.response.status).toBe(200)
    expect(Array.isArray((sessions.data as { data: unknown }).data)).toBe(true)

    const venues = await jsonRequest('/api/venues/occupancy')
    expect(venues.response.status).toBe(200)
    expect(
      (venues.data as { data: Array<{ status: string }> }).data
    ).not.toHaveLength(0)
  })

  it('requires valid staff credentials and creates a session', async () => {
    const invalid = await jsonRequest('/api/auth/login', {
      method: 'POST',
      body: { email: 'staff-001@local.invalid', password: 'wrong-password' }
    })
    expect(invalid.response.status).toBe(401)

    const login = await jsonRequest('/api/auth/login', {
      method: 'POST',
      body: {
        email: 'staff-001@local.invalid',
        password: 'staff1234'
      }
    })
    expect(login.response.status).toBe(200)
    const cookie = sessionCookie(login.response)

    const me = await jsonRequest('/api/auth/me', { cookie })
    expect(me.response.status).toBe(200)
    expect((me.data as { data: { id: string } }).data.id).toBe('staff-001')
  })

  it('clears the session on logout and rejects protected requests afterward', async () => {
    const cookie = await loginAs()
    const logout = await jsonRequest('/api/auth/logout', {
      method: 'POST',
      cookie
    })

    expect(logout.response.status).toBe(200)
    expect(logout.response.headers.get('set-cookie')).toMatch(
      /conference_staff_session=;.*Max-Age=0/i
    )

    const me = await jsonRequest('/api/auth/me')
    expect(me.response.status).toBe(401)

    const protectedApi = await jsonRequest('/api/attendees/search?q=王')
    expect(protectedApi.response.status).toBe(401)
  })

  it('rejects invalid-signature and expired sessions', async () => {
    const validCookie = await loginAs()
    const [cookieName, token] = validCookie.split('=')
    const [payload, signature] = token.split('.')
    const invalidSignature = signature.endsWith('A')
      ? `${signature.slice(0, -1)}B`
      : `${signature.slice(0, -1)}A`
    const invalidCookie = `${cookieName}=${payload}.${invalidSignature}`

    const invalidSignatureResponse = await jsonRequest('/api/auth/me', {
      cookie: invalidCookie
    })
    expect(invalidSignatureResponse.response.status).toBe(401)

    const expiredResponse = await jsonRequest('/api/auth/me', {
      cookie: expiredSessionCookie()
    })
    expect(expiredResponse.response.status).toBe(401)
  })

  it('enforces permission matrix for import and session update publishing', async () => {
    const staffCookie = await loginAs()

    const directoryByStaff = await jsonRequest('/api/attendees', {
      cookie: staffCookie
    })
    expect(
      directoryByStaff.response.status,
      JSON.stringify(directoryByStaff.data)
    ).toBe(403)

    const offlineCacheByStaff = await jsonRequest(
      '/api/attendees/offline-cache',
      { cookie: staffCookie }
    )
    expect(offlineCacheByStaff.response.status).toBe(200)
    const cachedAttendees = (
      offlineCacheByStaff.data as {
        data: Array<Record<string, unknown>>
        syncedAt: string
      }
    ).data
    expect(cachedAttendees).toContainEqual({
      registrationCode: 'REG-2026-001',
      name: '王小明',
      companyName: '星辰科技',
      mobileLast3: '333'
    })
    expect(offlineCacheByStaff.data).toMatchObject({
      syncedAt: expect.any(String)
    })
    expect(cachedAttendees[0]).not.toHaveProperty('mobile')
    expect(cachedAttendees[0]).not.toHaveProperty('email')
    expect(cachedAttendees[0]).not.toHaveProperty('ticketQrCode')
    expect(cachedAttendees[0]).not.toHaveProperty('status')

    const previewByStaff = await jsonRequest('/api/import/attendees/preview', {
      method: 'POST',
      cookie: staffCookie,
      body: { csv: 'name,company_name,mobile\n王小明,星辰科技,0911222333' }
    })
    expect(previewByStaff.response.status).toBe(403)

    const importByStaff = await jsonRequest('/api/import/attendees', {
      method: 'POST',
      cookie: staffCookie,
      body: { csv: 'name,company_name,mobile\n王小明,星辰科技,0911222333' }
    })
    expect(importByStaff.response.status).toBe(403)

    const adminCookie = await loginAs({
      email: 'admin@conference.local',
      password: 'admin1234'
    })
    const previewByAdmin = await jsonRequest('/api/import/attendees/preview', {
      method: 'POST',
      cookie: adminCookie,
      body: { csv: 'name,company_name,mobile\n王小明,星辰科技,0911222333' }
    })
    expect(previewByAdmin.response.status).toBe(200)

    const unauthorizedPublisherCookie = forgedSessionCookie({
      id: 'staff-999',
      name: 'Unauthorized Staff',
      role: 'staff'
    })
    const publishByUnauthorizedStaff = await jsonRequest(
      '/api/session-updates',
      {
        method: 'POST',
        cookie: unauthorizedPublisherCookie,
        body: {
          sessionId: 'sess-001',
          updateType: 'notice',
          payload: { message: 'Temporary notice' }
        }
      }
    )
    expect(publishByUnauthorizedStaff.response.status).toBe(403)
  })

  it('previews and imports CSV attendees idempotently and rejects conflicts atomically', async () => {
    const adminCookie = await loginAs({
      email: 'admin@conference.local',
      password: 'admin1234'
    })
    const staffCookie = await loginAs()
    const suffix = Date.now().toString().slice(-8)
    const newMobile = `098${suffix}`
    const csv = [
      'registration_code,name,company_name,mobile,email',
      'REG-2026-001,王小明,星辰科技,0911222333,ming.wang@example.com',
      'REG-2026-002,陳怡君,遠望顧問股份有限公司,0922444555,yi.updated@example.com',
      `,新增參加者,測試新公司,${newMobile},csv-new@example.com`
    ].join('\n')

    const preview = await jsonRequest('/api/import/attendees/preview', {
      method: 'POST',
      cookie: adminCookie,
      body: { csv }
    })
    expect(preview.response.status).toBe(200)
    expect(preview.data).toMatchObject({
      count: 3,
      conflicts: 0,
      data: [
        {
          record: {
            registrationCode: 'REG-2026-001',
            name: '王小明',
            companyName: '星辰科技',
            mobile: '0911222333',
            email: 'ming.wang@example.com'
          },
          action: 'unchanged',
          attendee: {
            id: 'att-001',
            registrationCode: 'REG-2026-001',
            name: '王小明',
            companyName: '星辰科技',
            mobile: '0911222333',
            email: 'ming.wang@example.com',
            status: 'registered',
            ticketQrCode: 'QR-REG-2026-001',
            checkinAt: null
          }
        },
        {
          record: {
            registrationCode: 'REG-2026-002',
            name: '陳怡君',
            companyName: '遠望顧問股份有限公司',
            mobile: '0922444555',
            email: 'yi.updated@example.com'
          },
          action: 'update',
          attendee: {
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
        },
        {
          record: {
            name: '新增參加者',
            companyName: '測試新公司',
            mobile: newMobile,
            email: 'csv-new@example.com'
          },
          action: 'create',
          attendee: null
        }
      ]
    })

    const imported = await jsonRequest('/api/import/attendees', {
      method: 'POST',
      cookie: adminCookie,
      body: { csv }
    })
    expect(imported.response.status).toBe(200)
    expect(imported.data).toMatchObject({
      count: 3,
      created: 1,
      updated: 1,
      unchanged: 1,
      data: [
        { action: 'unchanged', attendee: { id: 'att-001' } },
        {
          action: 'update',
          attendee: {
            id: 'att-002',
            companyName: '遠望顧問股份有限公司',
            email: 'yi.updated@example.com'
          }
        },
        {
          action: 'create',
          attendee: {
            name: '新增參加者',
            companyName: '測試新公司',
            mobile: newMobile,
            email: 'csv-new@example.com'
          }
        }
      ]
    })

    const repeatedImport = await jsonRequest('/api/import/attendees', {
      method: 'POST',
      cookie: adminCookie,
      body: { csv }
    })
    expect(repeatedImport.response.status).toBe(200)
    expect(repeatedImport.data).toMatchObject({
      count: 3,
      created: 0,
      updated: 0,
      unchanged: 3,
      data: [
        { action: 'unchanged' },
        { action: 'unchanged' },
        { action: 'unchanged' }
      ]
    })
    const newAttendee = await jsonRequest(
      `/api/attendees?q=${encodeURIComponent(newMobile)}`,
      { cookie: adminCookie }
    )
    expect((newAttendee.data as { data: Array<unknown> }).data).toHaveLength(1)

    const cancelled = await jsonRequest('/api/attendees/att-002/cancel', {
      method: 'POST',
      cookie: staffCookie
    })
    expect(cancelled.response.status).toBe(200)

    const conflictingCsv = [
      'registration_code,name,company_name,mobile,email',
      'REG-2026-001,不得更新的姓名,不得更新的公司,0911222333,not-updated@example.com',
      `,衝突時新增者,衝突測試公司,097${suffix},conflict-new@example.com`,
      'REG-2026-002,陳怡君,遠望顧問股份有限公司,0922444555,yi.updated@example.com'
    ].join('\n')
    const conflictPreview = await jsonRequest('/api/import/attendees/preview', {
      method: 'POST',
      cookie: adminCookie,
      body: { csv: conflictingCsv }
    })
    expect(conflictPreview.response.status).toBe(200)
    expect(conflictPreview.data).toMatchObject({
      count: 3,
      conflicts: 1,
      data: [
        { action: 'update' },
        { action: 'create' },
        {
          action: 'conflict',
          attendee: { id: 'att-002', status: 'cancelled' },
          message: '此參加者已取消或更換，不會自動恢復'
        }
      ]
    })

    const rejectedImport = await jsonRequest('/api/import/attendees', {
      method: 'POST',
      cookie: adminCookie,
      body: { csv: conflictingCsv }
    })
    expect(rejectedImport.response.status).toBe(409)

    const unchangedOriginal = await jsonRequest('/api/attendees?q=0911222333', {
      cookie: adminCookie
    })
    expect(
      (
        unchangedOriginal.data as {
          data: Array<{ name: string; companyName: string; email: string }>
        }
      ).data
    ).toContainEqual(
      expect.objectContaining({
        name: '王小明',
        companyName: '星辰科技',
        email: 'ming.wang@example.com'
      })
    )
    const absentConflictCreate = await jsonRequest(
      `/api/attendees?q=097${suffix}`,
      { cookie: adminCookie }
    )
    expect(
      (absentConflictCreate.data as { data: Array<unknown> }).data
    ).toHaveLength(0)
    const unchangedCancelled = await jsonRequest(
      '/api/attendees?q=0922444555',
      { cookie: adminCookie }
    )
    expect(
      (
        unchangedCancelled.data as {
          data: Array<{ status: string; companyName: string }>
        }
      ).data
    ).toContainEqual(
      expect.objectContaining({
        status: 'cancelled',
        companyName: '遠望顧問股份有限公司'
      })
    )
  })

  it('rejects protected APIs without a session', async () => {
    const search = await jsonRequest('/api/attendees/search?q=王')
    expect(search.response.status).toBe(401)

    const offlineCache = await jsonRequest('/api/attendees/offline-cache')
    expect(
      offlineCache.response.status,
      JSON.stringify(offlineCache.data)
    ).toBe(401)

    const checkin = await jsonRequest('/api/checkins', {
      method: 'POST',
      body: { registrationCode: 'REG-2026-001', channel: 'qr' }
    })
    expect(checkin.response.status).toBe(401)
  })

  it('allows one successful check-in and rejects duplicate same-person attempts', async () => {
    const login = await jsonRequest('/api/auth/login', {
      method: 'POST',
      body: {
        email: 'staff-001@local.invalid',
        password: 'staff1234'
      }
    })
    const cookie = sessionCookie(login.response)

    const registered = await jsonRequest('/api/attendees/on-site', {
      method: 'POST',
      cookie,
      body: {
        name: '重複報到測試參加者',
        companyName: '測試公司',
        mobile: `09${Date.now().toString().slice(-8)}`
      }
    })
    expect(registered.response.status).toBe(200)
    const registrationCode = (
      registered.data as { data: { registrationCode: string } }
    ).data.registrationCode

    const missing = await jsonRequest('/api/checkins', {
      method: 'POST',
      cookie,
      body: { channel: 'qr' }
    })
    expect(missing.response.status).toBe(400)

    const first = await jsonRequest('/api/checkins', {
      method: 'POST',
      cookie,
      body: {
        registrationCode,
        channel: 'qr',
        counterId: 'counter-1'
      }
    })
    expect(first.response.status).toBe(200)
    expect(
      (first.data as { data: { log: { result: string } } }).data.log.result
    ).toBe('success')

    const duplicate = await jsonRequest('/api/checkins', {
      method: 'POST',
      cookie,
      body: {
        registrationCode: `QR-${registrationCode}`,
        channel: 'qr',
        counterId: 'counter-2'
      }
    })
    expect(duplicate.response.status).toBe(200)
    expect(
      (duplicate.data as { data: { log: { result: string } } }).data.log.result
    ).toBe('duplicate')
  })

  it('returns one success and explicit duplicate results for concurrent API check-ins', async () => {
    const cookies = await Promise.all([
      loginAs(),
      loginAs({
        email: 'staff-002@local.invalid',
        password: 'staff1234'
      }),
      loginAs({
        email: 'staff-003@local.invalid',
        password: 'staff1234'
      })
    ])
    const registered = await jsonRequest('/api/attendees/on-site', {
      method: 'POST',
      cookie: cookies[0],
      body: {
        name: `併發報到-${Date.now()}`,
        companyName: 'API 併發測試',
        mobile: `09${(Date.now() + 1).toString().slice(-8)}`
      }
    })
    expect(registered.response.status).toBe(200)
    const registrationCode = (
      registered.data as { data: { registrationCode: string } }
    ).data.registrationCode

    const responses = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        jsonRequest('/api/checkins', {
          method: 'POST',
          cookie: cookies[index % cookies.length],
          body: { registrationCode, channel: 'qr' }
        })
      )
    )
    const results = responses.map(
      ({ data }) =>
        (data as { data: { log: { id: string; result: string } } }).data.log
    )
    expect(responses.every(({ response }) => response.status === 200)).toBe(
      true
    )
    expect(results.filter((log) => log.result === 'success')).toHaveLength(1)
    expect(results.filter((log) => log.result === 'duplicate')).toHaveLength(7)
    expect(new Set(results.map((log) => log.id)).size).toBe(8)
  })

  it('supports on-site registration, search, and venue occupancy updates', async () => {
    const cookie = await loginAs()

    const registered = await jsonRequest('/api/attendees/on-site', {
      method: 'POST',
      cookie,
      body: {
        name: 'API 測試參加者',
        companyName: '測試公司',
        mobile: '0987654321',
        email: 'api-test@example.com'
      }
    })
    expect(registered.response.status).toBe(200)

    const searched = await jsonRequest('/api/attendees/search?q=0987654321', {
      cookie
    })
    expect(searched.response.status).toBe(200)
    expect(
      (searched.data as { data: Array<{ name: string }> }).data
    ).toContainEqual(expect.objectContaining({ name: 'API 測試參加者' }))

    const occupied = await jsonRequest('/api/venues/venue-b/occupancy', {
      method: 'PATCH',
      cookie,
      body: { occupied: 130 }
    })
    expect(occupied.response.status).toBe(200)
    expect(
      (occupied.data as { data: { occupied: number; status: string } }).data
    ).toMatchObject({ occupied: 130, status: 'near_full' })

    const invalidOccupied = await jsonRequest('/api/venues/venue-b/occupancy', {
      method: 'PATCH',
      cookie,
      body: { occupied: 151 }
    })
    expect(invalidOccupied.response.status).toBe(400)
  })

  it('publishes and replays session updates', async () => {
    const cookie = await loginAs()

    const published = await jsonRequest('/api/session-updates', {
      method: 'POST',
      cookie,
      body: {
        sessionId: 'sess-001',
        updateType: 'room_change',
        payload: { venueId: 'venue-b' }
      }
    })
    expect(published.response.status).toBe(200)
    const updateId = (published.data as { data: { id: number } }).data.id

    const replay = await jsonRequest('/api/session-updates?since=0')
    expect(replay.response.status).toBe(200)
    expect(
      (replay.data as { data: Array<{ id: number }> }).data
    ).toContainEqual(expect.objectContaining({ id: updateId }))

    const noNewUpdates = await jsonRequest(
      `/api/session-updates?since=${updateId}`
    )
    expect((noNewUpdates.data as { data: Array<unknown> }).data).toHaveLength(0)
  })

  it('updates session time, speaker, and cancellation state and replays their events', async () => {
    const cookie = await loginAs()
    const changes = [
      {
        sessionId: 'sess-001',
        updateType: 'time_change',
        payload: {
          startAt: '2027-03-21T09:30:00+08:00',
          endAt: '2027-03-21T10:30:00+08:00'
        }
      },
      {
        sessionId: 'sess-002',
        updateType: 'speaker_change',
        payload: { speakerName: '更新後講者' }
      },
      {
        sessionId: 'sess-001',
        updateType: 'cancelled',
        payload: {}
      }
    ] as const
    const published: Array<{ id: number }> = []

    for (const change of changes) {
      const response = await jsonRequest('/api/session-updates', {
        method: 'POST',
        cookie,
        body: change
      })
      expect(response.response.status).toBe(200)
      published.push((response.data as { data: { id: number } }).data)

      if (change.updateType === 'time_change') {
        const sessions = (
          (await jsonRequest('/api/sessions')).data as {
            data: Array<{
              id: string
              startAt: string
              endAt: string
              status: string
            }>
          }
        ).data
        const updatedSession = sessions.find(({ id }) => id === 'sess-001')
        expect(updatedSession?.status).toBe('changed')
        expect(Date.parse(updatedSession?.startAt ?? '')).toBe(
          Date.parse(change.payload.startAt)
        )
        expect(Date.parse(updatedSession?.endAt ?? '')).toBe(
          Date.parse(change.payload.endAt)
        )
      }
    }

    const sessions = (
      (await jsonRequest('/api/sessions')).data as {
        data: Array<{
          id: string
          startAt: string
          endAt: string
          speakerName: string
          status: string
        }>
      }
    ).data
    const updatedTimeSession = sessions.find(({ id }) => id === 'sess-001')
    expect(updatedTimeSession).toMatchObject({ status: 'cancelled' })
    expect(Date.parse(updatedTimeSession?.startAt ?? '')).toBe(
      Date.parse('2027-03-21T09:30:00+08:00')
    )
    expect(Date.parse(updatedTimeSession?.endAt ?? '')).toBe(
      Date.parse('2027-03-21T10:30:00+08:00')
    )
    expect(sessions.find(({ id }) => id === 'sess-002')).toMatchObject({
      speakerName: '更新後講者',
      status: 'changed'
    })

    const replay = await jsonRequest(
      `/api/session-updates?since=${published[0].id - 1}`
    )
    expect(replay.response.status).toBe(200)
    expect(
      (
        replay.data as {
          data: Array<{
            id: number
            sessionId: string
            updateType: string
            payload: unknown
          }>
        }
      ).data
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: published[0].id,
          sessionId: 'sess-001',
          updateType: 'time_change',
          payload: changes[0].payload
        }),
        expect.objectContaining({
          id: published[1].id,
          sessionId: 'sess-002',
          updateType: 'speaker_change',
          payload: changes[1].payload
        }),
        expect.objectContaining({
          id: published[2].id,
          sessionId: 'sess-001',
          updateType: 'cancelled',
          payload: changes[2].payload
        })
      ])
    )
  })

  it.each([
    ['missing sessionId', { updateType: 'cancelled' }],
    ['blank sessionId', { sessionId: '  ', updateType: 'cancelled' }],
    ['non-string sessionId', { sessionId: 123, updateType: 'cancelled' }],
    ['missing updateType', { sessionId: 'sess-001' }],
    [
      'unsupported updateType',
      { sessionId: 'sess-001', updateType: 'invalid' }
    ],
    [
      'missing venueId',
      { sessionId: 'sess-001', updateType: 'room_change', payload: {} }
    ],
    [
      'non-string venueId',
      {
        sessionId: 'sess-001',
        updateType: 'room_change',
        payload: { venueId: 123 }
      }
    ],
    [
      'missing speakerName',
      { sessionId: 'sess-001', updateType: 'speaker_change', payload: {} }
    ],
    [
      'blank speakerName',
      {
        sessionId: 'sess-001',
        updateType: 'speaker_change',
        payload: { speakerName: '  ' }
      }
    ],
    [
      'non-string speakerName',
      {
        sessionId: 'sess-001',
        updateType: 'speaker_change',
        payload: { speakerName: 123 }
      }
    ],
    [
      'missing notice message',
      { sessionId: 'sess-001', updateType: 'notice', payload: {} }
    ],
    [
      'blank notice message',
      {
        sessionId: 'sess-001',
        updateType: 'notice',
        payload: { message: '  ' }
      }
    ],
    [
      'non-string notice message',
      {
        sessionId: 'sess-001',
        updateType: 'notice',
        payload: { message: 123 }
      }
    ],
    [
      'missing startAt',
      {
        sessionId: 'sess-001',
        updateType: 'time_change',
        payload: { endAt: '2027-03-21T10:30:00+08:00' }
      }
    ],
    [
      'missing endAt',
      {
        sessionId: 'sess-001',
        updateType: 'time_change',
        payload: { startAt: '2027-03-21T09:30:00+08:00' }
      }
    ],
    [
      'invalid date',
      {
        sessionId: 'sess-001',
        updateType: 'time_change',
        payload: { startAt: 'not-a-date', endAt: '2027-03-21T10:30:00+08:00' }
      }
    ],
    [
      'startAt equal to endAt',
      {
        sessionId: 'sess-001',
        updateType: 'time_change',
        payload: {
          startAt: '2027-03-21T10:30:00+08:00',
          endAt: '2027-03-21T10:30:00+08:00'
        }
      }
    ],
    [
      'startAt later than endAt',
      {
        sessionId: 'sess-001',
        updateType: 'time_change',
        payload: {
          startAt: '2027-03-21T10:40:00+08:00',
          endAt: '2027-03-21T10:30:00+08:00'
        }
      }
    ]
  ])('returns 400 for invalid update payload: %s', async (_label, body) => {
    const cookie = await loginAs()
    const invalid = await jsonRequest('/api/session-updates', {
      method: 'POST',
      cookie,
      body
    })
    expect(invalid.response.status).toBe(400)
  })

  it('returns 404 for a missing session without recording an event or mutation', async () => {
    const cookie = await loginAs()
    const beforeSessions = await jsonRequest('/api/sessions')
    const beforeUpdates = await jsonRequest('/api/session-updates?since=0')

    const missing = await jsonRequest('/api/session-updates', {
      method: 'POST',
      cookie,
      body: {
        sessionId: 'session-does-not-exist',
        updateType: 'cancelled',
        payload: {}
      }
    })
    expect(missing.response.status).toBe(404)

    const afterSessions = await jsonRequest('/api/sessions')
    const afterUpdates = await jsonRequest('/api/session-updates?since=0')
    expect(afterSessions.data).toEqual(beforeSessions.data)
    expect(afterUpdates.data).toEqual(beforeUpdates.data)
  })

  it.each(['-1', 'not-a-number', '', '1.5', '1abc'])(
    'returns 400 for invalid replay cursor %s',
    async (since) => {
      const invalid = await jsonRequest(`/api/session-updates?since=${since}`)
      expect(invalid.response.status).toBe(400)
    }
  )

  it('replays missed session updates after reconnect via since cursor', async () => {
    const cookie = await loginAs()
    const first = await jsonRequest('/api/session-updates', {
      method: 'POST',
      cookie,
      body: {
        sessionId: 'sess-001',
        updateType: 'notice',
        payload: { message: `first-${Date.now()}` }
      }
    })
    const firstId = (first.data as { data: { id: number } }).data.id

    const second = await jsonRequest('/api/session-updates', {
      method: 'POST',
      cookie,
      body: {
        sessionId: 'sess-002',
        updateType: 'notice',
        payload: { message: `second-${Date.now()}` }
      }
    })
    const secondId = (second.data as { data: { id: number } }).data.id
    expect(secondId).toBeGreaterThan(firstId)
    const replayed = await jsonRequest(`/api/session-updates?since=${firstId}`)
    expect(replayed.response.status).toBe(200)
    const updates = (replayed.data as { data: Array<{ id: number }> }).data
    expect(updates).toContainEqual(expect.objectContaining({ id: secondId }))
    expect(updates).not.toContainEqual(expect.objectContaining({ id: firstId }))
  })

  it('maps attendee replacement and cancellation API error states', async () => {
    const cookie = await loginAs()
    const unknownCancel = await jsonRequest(
      '/api/attendees/att-unknown/cancel',
      {
        method: 'POST',
        cookie
      }
    )
    expect(unknownCancel.response.status).toBe(404)

    const unknownReplace = await jsonRequest(
      '/api/attendees/att-unknown/replace',
      {
        method: 'POST',
        cookie,
        body: { name: '測試換人', mobile: '0911222333' }
      }
    )
    expect(unknownReplace.response.status).toBe(404)

    const replacementTarget = await jsonRequest('/api/attendees/on-site', {
      method: 'POST',
      cookie,
      body: {
        name: `更換原始-${Date.now()}`,
        companyName: '換人測試公司',
        mobile: `09${(Date.now() + 7).toString().slice(-8)}`
      }
    })
    expect(replacementTarget.response.status).toBe(200)
    const attendeeId = (replacementTarget.data as { data: { id: string } }).data
      .id

    const replaced = await jsonRequest(`/api/attendees/${attendeeId}/replace`, {
      method: 'POST',
      cookie,
      body: { name: '替換後參加者', mobile: '0999888777' }
    })
    expect(replaced.response.status).toBe(200)
    const replacement = (
      replaced.data as {
        data: { replacement: { id: string; registrationCode: string } }
      }
    ).data.replacement
    const checkedInReplacement = await jsonRequest('/api/checkins', {
      method: 'POST',
      cookie,
      body: {
        registrationCode: replacement.registrationCode,
        channel: 'name',
        counterId: 'counter-test'
      }
    })
    expect(checkedInReplacement.response.status).toBe(200)

    const replaceAgain = await jsonRequest(
      `/api/attendees/${replacement.id}/replace`,
      {
        method: 'POST',
        cookie,
        body: { name: '再次替換', mobile: '0988777666' }
      }
    )
    expect(replaceAgain.response.status).toBe(409)

    const cancelReplaced = await jsonRequest(
      `/api/attendees/${attendeeId}/cancel`,
      {
        method: 'POST',
        cookie
      }
    )
    expect(cancelReplaced.response.status).toBe(409)

    const cancelCheckedInTarget = await jsonRequest('/api/attendees/on-site', {
      method: 'POST',
      cookie,
      body: {
        name: `取消限制-${Date.now()}`,
        companyName: '取消測試公司',
        mobile: `09${(Date.now() + 17).toString().slice(-8)}`
      }
    })
    const checkinCode = (
      cancelCheckedInTarget.data as { data: { registrationCode: string } }
    ).data.registrationCode
    await jsonRequest('/api/checkins', {
      method: 'POST',
      cookie,
      body: {
        registrationCode: checkinCode,
        channel: 'qr',
        counterId: 'counter-1'
      }
    })
    const checkedInAttendeeId = (
      cancelCheckedInTarget.data as { data: { id: string } }
    ).data.id
    const cancelCheckedIn = await jsonRequest(
      `/api/attendees/${checkedInAttendeeId}/cancel`,
      {
        method: 'POST',
        cookie
      }
    )
    expect(cancelCheckedIn.response.status).toBe(409)
  })

  it('cancels attendees, blocks check-in, and filters the admin directory', async () => {
    const cookie = await loginAs({
      email: 'admin@conference.local',
      password: 'admin1234'
    })
    const suffix = Date.now().toString().slice(-8)
    const createAttendee = async (name: string, mobileSuffix: number) => {
      const created = await jsonRequest('/api/attendees/on-site', {
        method: 'POST',
        cookie,
        body: {
          name,
          companyName: `名單篩選公司-${suffix}`,
          mobile: `09${(Number(suffix) + mobileSuffix).toString().slice(-8)}`
        }
      })
      expect(created.response.status).toBe(200)
      return (
        created.data as { data: { id: string; registrationCode: string } }
      ).data
    }

    const cancelledTarget = await createAttendee(`取消流程-${suffix}`, 1)
    const checkedInTarget = await createAttendee(`已報到流程-${suffix}`, 2)
    const notCheckedInTarget = await createAttendee(`未報到流程-${suffix}`, 3)

    const cancelled = await jsonRequest(
      `/api/attendees/${cancelledTarget.id}/cancel`,
      { method: 'POST', cookie }
    )
    expect(cancelled.response.status).toBe(200)
    expect(cancelled.data).toMatchObject({
      data: { id: cancelledTarget.id, status: 'cancelled', checkinAt: null }
    })

    const cancelledCheckin = await jsonRequest('/api/checkins', {
      method: 'POST',
      cookie,
      body: {
        registrationCode: cancelledTarget.registrationCode,
        channel: 'qr',
        counterId: 'counter-test'
      }
    })
    expect(cancelledCheckin.response.status).toBe(404)
    expect(cancelledCheckin.data).toMatchObject({
      data: {
        attendee: { status: 'cancelled', checkinAt: null },
        log: { result: 'not_found' }
      }
    })

    const checkedIn = await jsonRequest('/api/checkins', {
      method: 'POST',
      cookie,
      body: {
        registrationCode: checkedInTarget.registrationCode,
        channel: 'qr',
        counterId: 'counter-test'
      }
    })
    expect(checkedIn.response.status).toBe(200)

    const cancelledFilter = await jsonRequest(
      `/api/attendees?status=cancelled&q=${encodeURIComponent(suffix)}`,
      { cookie }
    )
    expect(cancelledFilter.data).toMatchObject({
      count: 1,
      data: [{ id: cancelledTarget.id, status: 'cancelled' }]
    })

    const checkedInFilter = await jsonRequest(
      `/api/attendees?status=registered&checkin=checked_in&q=${encodeURIComponent(
        `名單篩選公司-${suffix}`
      )}`,
      { cookie }
    )
    expect(checkedInFilter.data).toMatchObject({
      count: 1,
      data: [
        {
          id: checkedInTarget.id,
          status: 'registered',
          checkinAt: expect.any(String)
        }
      ]
    })

    const notCheckedInFilter = await jsonRequest(
      `/api/attendees?checkin=not_checked_in&q=${encodeURIComponent(
        notCheckedInTarget.registrationCode
      )}`,
      { cookie }
    )
    expect(notCheckedInFilter.data).toMatchObject({
      count: 1,
      data: [
        {
          id: notCheckedInTarget.id,
          status: 'registered',
          checkinAt: null
        }
      ]
    })
  })
})

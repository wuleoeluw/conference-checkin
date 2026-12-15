import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const port = 3217
const baseUrl = `http://127.0.0.1:${port}`
let server: ChildProcess
const startsInPreviewMode =
  process.env.CI === 'true' || process.env.NUXT_API_TEST_MODE === 'preview'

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

  it('rejects protected APIs without a session', async () => {
    const search = await jsonRequest('/api/attendees/search?q=王')
    expect(search.response.status).toBe(401)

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

  it('supports on-site registration, search, and venue occupancy updates', async () => {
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
    const login = await jsonRequest('/api/auth/login', {
      method: 'POST',
      body: {
        email: 'staff-001@local.invalid',
        password: 'staff1234'
      }
    })
    const cookie = sessionCookie(login.response)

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
})

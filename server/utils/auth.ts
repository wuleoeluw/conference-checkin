import { createHmac } from 'node:crypto'
import type { H3Event } from 'h3'
import { createError, getCookie, setCookie } from 'h3'
import { getPrismaClient, usesPrisma } from './prisma'
import { hashPassword, verifyPassword } from './password'
import type { AuthStaff } from '../../shared/types/conference'

const SESSION_COOKIE = 'conference_staff_session'
const SESSION_LIFETIME_SECONDS = 60 * 60 * 12
const SESSION_SECRET =
  process.env.AUTH_SESSION_SECRET || 'local-development-session-secret'
const SESSION_UPDATE_ALLOWED_STAFF_IDS = new Set([
  'staff-001',
  'staff-002',
  'staff-003'
])

type StoredStaff = Omit<AuthStaff, 'counterId'> & {
  email: string
  passwordHash: string
  isActive: boolean
}

const LEGACY_PASSWORD_HASH = 'not-used-by-header-auth'
const INITIAL_ADMIN_PASSWORD = process.env.INITIAL_ADMIN_PASSWORD || 'admin1234'
const INITIAL_STAFF_PASSWORD = process.env.INITIAL_STAFF_PASSWORD || 'staff1234'

function assignCounter(staff: Omit<AuthStaff, 'counterId'>): AuthStaff {
  const suffix = staff.id.match(/(\d+)$/)?.[1]
  return {
    ...staff,
    counterId: suffix ? `counter-${Number(suffix)}` : 'counter-unknown'
  }
}

const localStaff: StoredStaff[] = [
  {
    id: 'admin-001',
    name: 'Administrator',
    email: 'admin@conference.local',
    passwordHash: hashPassword('admin1234', 'conference-admin'),
    role: 'admin',
    isActive: true
  },
  {
    id: 'staff-001',
    name: 'Staff 001',
    email: 'staff-001@local.invalid',
    passwordHash: hashPassword('staff1234', 'conference-staff-001'),
    role: 'staff',
    isActive: true
  },
  {
    id: 'staff-002',
    name: 'Staff 002',
    email: 'staff-002@local.invalid',
    passwordHash: hashPassword('staff1234', 'conference-staff-002'),
    role: 'staff',
    isActive: true
  },
  {
    id: 'staff-003',
    name: 'Staff 003',
    email: 'staff-003@local.invalid',
    passwordHash: hashPassword('staff1234', 'conference-staff-003'),
    role: 'staff',
    isActive: true
  }
]

function sign(value: string): string {
  return createHmac('sha256', SESSION_SECRET).update(value).digest('base64url')
}

function createSessionToken(staff: AuthStaff): string {
  const payload = Buffer.from(
    JSON.stringify({
      id: staff.id,
      name: staff.name,
      role: staff.role,
      expiresAt: Date.now() + SESSION_LIFETIME_SECONDS * 1000
    })
  ).toString('base64url')
  return `${payload}.${sign(payload)}`
}

function readSession(event: H3Event): AuthStaff | null {
  const token = getCookie(event, SESSION_COOKIE)
  if (!token) return null
  const [payload, signature] = token.split('.')
  if (!payload || !signature || sign(payload) !== signature) return null

  try {
    const session = JSON.parse(
      Buffer.from(payload, 'base64url').toString()
    ) as Omit<AuthStaff, 'counterId'> & { expiresAt: number }
    if (
      !session.id ||
      !session.name ||
      (session.role !== 'admin' && session.role !== 'staff') ||
      session.expiresAt <= Date.now()
    ) {
      return null
    }
    return assignCounter({
      id: session.id,
      name: session.name,
      role: session.role
    })
  } catch {
    return null
  }
}

export async function authenticateStaff(
  email: string,
  password: string
): Promise<AuthStaff | null> {
  const normalizedEmail = email.trim().toLowerCase()
  const prisma = usesPrisma() ? getPrismaClient() : null
  let staff = prisma
    ? await prisma.staffUser.findUnique({ where: { email: normalizedEmail } })
    : localStaff.find((item) => item.email.toLowerCase() === normalizedEmail)
  if (
    !staff &&
    prisma &&
    normalizedEmail === 'admin@conference.local' &&
    password === INITIAL_ADMIN_PASSWORD
  ) {
    staff = await prisma.staffUser.create({
      data: {
        id: 'admin-001',
        name: 'Administrator',
        email: normalizedEmail,
        passwordHash: hashPassword(password),
        role: 'admin'
      }
    })
  }
  if (!staff?.isActive) {
    return null
  }

  if (staff.passwordHash === LEGACY_PASSWORD_HASH && prisma) {
    const initialPassword =
      staff.role === 'admin' ? INITIAL_ADMIN_PASSWORD : INITIAL_STAFF_PASSWORD
    if (password !== initialPassword) return null

    await prisma.staffUser.update({
      where: { id: staff.id },
      data: { passwordHash: hashPassword(password) }
    })
    return assignCounter({ id: staff.id, name: staff.name, role: staff.role })
  }

  if (!verifyPassword(password, staff.passwordHash)) return null
  return assignCounter({ id: staff.id, name: staff.name, role: staff.role })
}

export function startStaffSession(event: H3Event, staff: AuthStaff): void {
  setCookie(event, SESSION_COOKIE, createSessionToken(staff), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_LIFETIME_SECONDS
  })
}

export function clearStaffSession(event: H3Event): void {
  setCookie(event, SESSION_COOKIE, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0
  })
}

export function getStaff(event: H3Event): AuthStaff | null {
  return readSession(event)
}

export function requireStaff(event: H3Event): AuthStaff {
  const staff = readSession(event)
  if (!staff) {
    throw createError({ statusCode: 401, statusMessage: 'Please log in.' })
  }
  return staff
}

export function requireSessionUpdatePublisher(event: H3Event): AuthStaff {
  const staff = requireStaff(event)
  if (
    staff.role !== 'admin' &&
    !SESSION_UPDATE_ALLOWED_STAFF_IDS.has(staff.id)
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only designated staff can publish session updates.'
    })
  }
  return staff
}

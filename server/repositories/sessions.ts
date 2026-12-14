import { Prisma } from '@prisma/client'
import type {
  Session,
  SessionUpdate,
  VenueOccupancy
} from '../../shared/types/conference'
import {
  createSessionUpdate,
  listSessionUpdates,
  listSessions,
  listVenueOccupancy,
  updateVenueOccupied
} from '../utils/domain'
import { getPrismaClient, usesPrisma } from '../utils/prisma'
import type { CreateSessionUpdateInput } from './contracts'
import { ensureStaffUser, toSessionUpdate } from './prisma-helpers'

export async function getSessions(): Promise<Session[]> {
  if (!usesPrisma()) return listSessions()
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

export async function getVenueOccupancy(): Promise<VenueOccupancy[]> {
  if (!usesPrisma()) return listVenueOccupancy()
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

export async function updateVenueOccupancy(
  venueId: string,
  occupied: number
): Promise<VenueOccupancy> {
  if (!usesPrisma()) return updateVenueOccupied(venueId, occupied)

  const updated = await getPrismaClient().venue.updateMany({
    where: { id: venueId, capacity: { gte: occupied } },
    data: { occupied }
  })
  if (updated.count === 0) {
    const venue = await getPrismaClient().venue.findUnique({
      where: { id: venueId }
    })
    if (!venue) throw new Error('VENUE_NOT_FOUND')
    throw new Error('VENUE_OCCUPIED_INVALID')
  }
  const venue = await getPrismaClient().venue.findUniqueOrThrow({
    where: { id: venueId }
  })
  const ratio = venue.capacity === 0 ? 0 : venue.occupied / venue.capacity
  return {
    id: venue.id,
    name: venue.name,
    capacity: venue.capacity,
    occupied: venue.occupied,
    status: ratio >= 1 ? 'full' : ratio >= 0.85 ? 'near_full' : 'available'
  }
}

export async function getSessionUpdates(
  since: number
): Promise<SessionUpdate[]> {
  if (!usesPrisma()) return listSessionUpdates(since)
  const updates = await getPrismaClient().sessionUpdate.findMany({
    where: { id: { gt: since } },
    orderBy: { id: 'asc' }
  })
  return updates.map(toSessionUpdate)
}

export async function publishSessionUpdate(
  input: CreateSessionUpdateInput
): Promise<SessionUpdate> {
  if (!usesPrisma()) return createSessionUpdate(input)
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
    if (updatedSession.count === 0) throw new Error('SESSION_NOT_FOUND')
    return toSessionUpdate(
      await tx.sessionUpdate.create({
        data: {
          sessionId: input.sessionId,
          updateType: input.updateType,
          payloadJson: input.payload as Prisma.InputJsonObject,
          createdByStaffId: input.staffId
        }
      })
    )
  })
}

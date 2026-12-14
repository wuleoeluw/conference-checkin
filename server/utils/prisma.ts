import { PrismaClient } from '@prisma/client'

declare global {
  var prismaClient: PrismaClient | undefined
}

export function getPrismaClient(): PrismaClient {
  globalThis.prismaClient ??= new PrismaClient()
  return globalThis.prismaClient
}

export function usesPrisma(): boolean {
  return process.env.PERSISTENCE_MODE === 'prisma'
}

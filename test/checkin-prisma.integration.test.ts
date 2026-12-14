import { afterAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'

const enabled =
  process.env.RUN_PRISMA_INTEGRATION === 'true' &&
  Boolean(process.env.POSTGRES_PRISMA_URL)

describe.skipIf(!enabled)('Prisma check-in integration', () => {
  const prisma = new PrismaClient()

  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('keeps a single successful atomic update under concurrency', async () => {
    const attendee = await prisma.attendee.create({
      data: {
        registrationCode: `TEST-${crypto.randomUUID()}`,
        ticketQrCode: `QR-TEST-${crypto.randomUUID()}`,
        name: 'Concurrency Test',
        companyName: 'CI',
        mobile: `09${Date.now().toString().slice(-8)}`
      }
    })

    try {
      const results = await Promise.all(
        Array.from({ length: 8 }, () =>
          prisma.attendee.updateMany({
            where: { id: attendee.id, checkinAt: null },
            data: { checkinAt: new Date() }
          })
        )
      )
      expect(results.reduce((total, result) => total + result.count, 0)).toBe(1)
    } finally {
      await prisma.attendee.delete({ where: { id: attendee.id } })
    }
  })
})

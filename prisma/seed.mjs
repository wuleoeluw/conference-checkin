import { PrismaClient } from '@prisma/client'
import { scryptSync } from 'node:crypto'

const prisma = new PrismaClient()

function hashPassword(password, salt) {
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`
}

async function main() {
  await prisma.staffUser.upsert({
    where: { id: 'admin-001' },
    update: {
      passwordHash: hashPassword('admin1234', 'conference-admin')
    },
    create: {
      id: 'admin-001',
      name: 'Administrator',
      email: 'admin@conference.local',
      passwordHash: hashPassword('admin1234', 'conference-admin'),
      role: 'admin'
    }
  })

  for (const staffId of ['staff-001', 'staff-002', 'staff-003']) {
    await prisma.staffUser.updateMany({
      where: { id: staffId },
      data: {
        passwordHash: hashPassword('staff1234', `conference-${staffId}`)
      }
    })
  }

  await prisma.staffUser.createMany({
    data: [
      {
        id: 'staff-001',
        name: 'Staff 001',
        email: 'staff-001@local.invalid',
        passwordHash: hashPassword('staff1234', 'conference-staff-001'),
        role: 'staff'
      },
      {
        id: 'staff-002',
        name: 'Staff 002',
        email: 'staff-002@local.invalid',
        passwordHash: hashPassword('staff1234', 'conference-staff-002'),
        role: 'staff'
      },
      {
        id: 'staff-003',
        name: 'Staff 003',
        email: 'staff-003@local.invalid',
        passwordHash: hashPassword('staff1234', 'conference-staff-003'),
        role: 'staff'
      }
    ],
    skipDuplicates: true
  })

  await prisma.venue.createMany({
    data: [
      { id: 'venue-main', name: '主廳', capacity: 800, occupied: 620 },
      { id: 'venue-a', name: 'A 廳', capacity: 300, occupied: 255 },
      { id: 'venue-b', name: 'B 廳', capacity: 150, occupied: 145 },
      { id: 'venue-c', name: 'C 廳', capacity: 150, occupied: 98 }
    ],
    skipDuplicates: true
  })

  await prisma.session.createMany({
    data: [
      {
        id: 'sess-001',
        title: '2027 產業趨勢關鍵觀察',
        speakerName: '林家豪',
        venueId: 'venue-main',
        startAt: new Date('2027-03-21T09:00:00+08:00'),
        endAt: new Date('2027-03-21T10:00:00+08:00')
      },
      {
        id: 'sess-002',
        title: 'AI 導入實戰與治理',
        speakerName: '張思涵',
        venueId: 'venue-a',
        startAt: new Date('2027-03-21T10:20:00+08:00'),
        endAt: new Date('2027-03-21T11:10:00+08:00')
      }
    ],
    skipDuplicates: true
  })

  await prisma.attendee.createMany({
    data: [
      {
        id: 'att-001',
        registrationCode: 'REG-2026-001',
        name: '王小明',
        companyName: '星辰科技',
        mobile: '0911222333',
        email: 'ming.wang@example.com',
        ticketQrCode: 'QR-REG-2026-001'
      },
      {
        id: 'att-002',
        registrationCode: 'REG-2026-002',
        name: '陳怡君',
        companyName: '遠望顧問',
        mobile: '0922444555',
        email: 'yi.chen@example.com',
        ticketQrCode: 'QR-REG-2026-002'
      }
    ],
    skipDuplicates: true
  })
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })

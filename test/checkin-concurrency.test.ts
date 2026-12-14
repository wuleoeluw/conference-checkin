import { beforeEach, describe, expect, it } from 'vitest'
import {
  __resetInMemoryDataForTests,
  checkInByRegistrationCode
} from '../server/utils/domain'

describe('check-in concurrency and latency', () => {
  beforeEach(() => {
    __resetInMemoryDataForTests()
  })

  it('allows only one success when eight counters check in the same ticket', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        Promise.resolve().then(() =>
          checkInByRegistrationCode({
            registrationCode: 'REG-2026-001',
            channel: 'qr',
            counterId: `counter-${index + 1}`,
            operatorId: `staff-${String((index % 3) + 1).padStart(3, '0')}`
          })
        )
      )
    )

    expect(
      results.filter((result) => result.log.result === 'success')
    ).toHaveLength(1)
    expect(
      results.filter((result) => result.log.result === 'duplicate')
    ).toHaveLength(7)
  })

  it('completes an eight-counter check-in burst within three seconds', async () => {
    const startedAt = performance.now()

    await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        Promise.resolve().then(() =>
          checkInByRegistrationCode({
            registrationCode: 'REG-2026-001',
            channel: 'qr',
            counterId: `counter-${index + 1}`,
            operatorId: 'staff-001'
          })
        )
      )
    )

    const durationMs = performance.now() - startedAt
    expect(durationMs).toBeLessThan(3000)
  })
})

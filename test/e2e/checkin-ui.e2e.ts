import type { Browser, BrowserContext, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

const RECONNECT_TEST_SESSION_ID = 'sess-002'

interface PublishedUpdate {
  id: number
  sessionId: string
  updateType: string
  payload: Record<string, unknown>
  createdByStaffId: string
  createdAt: string
}

async function openCheckin(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: '櫃台報到' }).click()
}

async function openFreshAgenda(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.removeItem('conference-checkin-agenda-v1')
    localStorage.removeItem('conference-checkin-update-cursor-v1')
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '議程' })).toBeVisible()
}

async function openIsolatedAgenda(
  browser: Browser
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext()
  const page = await context.newPage()
  await openFreshAgenda(page)
  return { context, page }
}

async function publishSessionUpdate(
  page: Page,
  updateType: 'room_change' | 'time_change' | 'speaker_change' | 'notice',
  payload: Record<string, string>
): Promise<PublishedUpdate> {
  return page.evaluate(
    async ({ sessionId, type, updatePayload }) => {
      const response = await fetch('/api/session-updates', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          updateType: type,
          payload: updatePayload
        })
      })
      if (!response.ok) {
        throw new Error(`Publishing session update failed: ${response.status}`)
      }
      return ((await response.json()) as { data: PublishedUpdate }).data
    },
    {
      sessionId: RECONNECT_TEST_SESSION_ID,
      type: updateType,
      updatePayload: payload
    }
  )
}

async function waitCheckinState(page: Page): Promise<'login' | 'checkin'> {
  const loginHeading = page.getByRole('heading', { name: '登入櫃台系統' })
  const checkinHeading = page.getByRole('heading', { name: '櫃台報到' })
  await expect(loginHeading.or(checkinHeading)).toBeVisible({ timeout: 15_000 })
  return (await checkinHeading.count()) > 0 ? 'checkin' : 'login'
}

async function loginAsStaff(page: Page): Promise<void> {
  await openCheckin(page)
  let state = await waitCheckinState(page)
  if (state === 'checkin') {
    await page.getByRole('button', { name: '登出' }).click()
    await openCheckin(page)
    state = await waitCheckinState(page)
  }
  await expect(state).toBe('login')
  await page.getByLabel('密碼').fill('staff1234')
  await page.getByRole('button', { name: '登入' }).click()
  await expect(page.getByRole('heading', { name: '櫃台報到' })).toBeVisible()
}

async function openOnSiteRegistration(page: Page): Promise<void> {
  await page.locator('.onsite-section summary').click()
}

async function openSearchFallback(page: Page): Promise<void> {
  await page.locator('.fallback-flow summary').click()
}

test('shows login error then allows successful login', async ({ page }) => {
  await openCheckin(page)
  const state = await waitCheckinState(page)
  if (state === 'checkin') {
    await page.getByRole('button', { name: '登出' }).click()
    await openCheckin(page)
    await expect(
      page.getByRole('heading', { name: '登入櫃台系統' })
    ).toBeVisible()
  }
  await page.getByLabel('密碼').fill('wrong-password')
  await page.getByRole('button', { name: '登入' }).click()
  await expect(page.getByRole('alert')).toContainText('Email 或密碼不正確')

  await page.getByLabel('密碼').fill('staff1234')
  await page.getByRole('button', { name: '登入' }).click()
  await expect(page.getByRole('heading', { name: '櫃台報到' })).toBeVisible()
  await expect(page.getByText('Staff 001')).toBeVisible()
  await expect(page.getByLabel('櫃台編號')).toHaveValue('counter-1')
  await expect(page.getByLabel('櫃台編號')).toHaveAttribute('readonly', '')
})

test('syncs session and venue updates to another client without refresh', async ({
  page
}) => {
  const attendeePage = await page.context().newPage()
  await attendeePage.goto('/')
  await expect(
    attendeePage.getByRole('heading', { name: '議程' })
  ).toBeVisible()

  const venueResponse = await attendeePage.evaluate(async () => {
    const response = await fetch('/api/venues/occupancy', {
      cache: 'no-store'
    })
    return (await response.json()) as {
      data: Array<{
        id: string
        name: string
        capacity: number
        occupied: number
      }>
    }
  })
  const venue = venueResponse.data.find((item) => item.name === 'B 廳')
  expect(venue).toBeDefined()
  if (!venue) throw new Error('Seeded B 廳 venue is missing')
  const nextOccupancy =
    venue.occupied < venue.capacity ? venue.occupied + 1 : venue.occupied - 1

  await loginAsStaff(page)
  await page.getByRole('button', { name: '發布異動' }).click()
  await page.getByLabel('B 廳目前人數').fill(String(nextOccupancy))
  await page
    .locator('.venue-editor')
    .filter({ hasText: 'B 廳' })
    .getByRole('button', { name: '更新' })
    .click()
  await expect(
    attendeePage
      .locator('.venue-card')
      .filter({ hasText: 'B 廳' })
      .locator('.venue-count')
  ).toContainText(`${nextOccupancy} / ${venue.capacity} 人`, {
    timeout: 10_000
  })

  await page.getByLabel('異動類型').selectOption('room_change')
  await page.getByLabel('新廳別').selectOption({ label: 'B 廳（容量 150）' })
  await page.getByRole('button', { name: '確認發布' }).click()
  const sessionCard = attendeePage
    .locator('.session-card')
    .filter({ hasText: '2027 產業趨勢關鍵觀察' })
  await expect(sessionCard).toContainText('已異動', { timeout: 10_000 })
  await expect(sessionCard.locator('.venue')).toContainText('B 廳')

  await attendeePage.close()
})

test('loads the full agenda after reconnecting from an initial load failure', async ({
  page
}) => {
  let allowAgendaRequest = false
  await page.addInitScript(() => {
    localStorage.removeItem('conference-checkin-agenda-v1')
    localStorage.removeItem('conference-checkin-update-cursor-v1')
  })
  await page.route('**/api/sessions', async (route) => {
    if (allowAgendaRequest) {
      await route.continue()
    } else {
      await route.abort()
    }
  })

  await page.goto('/')
  await expect(page.locator('.error-banner')).toContainText('目前無法取得議程')

  await page.context().setOffline(true)
  allowAgendaRequest = true
  await page.context().setOffline(false)

  await expect(
    page.locator('.session-card').filter({ hasText: '2027 產業趨勢關鍵觀察' })
  ).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.session-card')).toHaveCount(2)
  await expect(page.locator('.error-banner')).toHaveCount(0)
  await expect(page.getByText('定期同步中')).toBeVisible()
})

test('catches up all session updates published while the attendee is offline', async ({
  page,
  browser
}) => {
  await loginAsStaff(page)
  const { context: attendeeContext, page: attendeePage } =
    await openIsolatedAgenda(browser)
  await attendeeContext.setOffline(true)

  const roomUpdate = await publishSessionUpdate(page, 'room_change', {
    venueId: 'venue-b'
  })
  const timeUpdate = await publishSessionUpdate(page, 'time_change', {
    startAt: '2027-03-21T11:30:00+08:00',
    endAt: '2027-03-21T12:15:00+08:00'
  })
  const speakerUpdate = await publishSessionUpdate(page, 'speaker_change', {
    speakerName: '離線期間更新講者'
  })

  await attendeeContext.setOffline(false)
  await expect(attendeePage.locator('.update-alert')).toContainText(
    '講者已更換',
    { timeout: 15_000 }
  )
  await expect(
    attendeePage
      .locator('.session-card')
      .filter({
        hasText: 'AI 導入實戰與治理'
      })
      .locator('.venue')
  ).toHaveText('B 廳')
  await expect(
    attendeePage
      .locator('.session-card')
      .filter({ hasText: 'AI 導入實戰與治理' })
      .locator('.speaker')
  ).toHaveText('離線期間更新講者')
  await expect
    .poll(() =>
      attendeePage.evaluate(() => {
        const cached = JSON.parse(
          localStorage.getItem('conference-checkin-agenda-v1') ?? '{}'
        ) as {
          sessions?: Array<{
            id: string
            startAt: string
            endAt: string
            speakerName: string
          }>
        }
        const session = cached.sessions?.find((item) => item.id === 'sess-002')
        return session
          ? {
              startAt: new Date(session.startAt).toISOString(),
              endAt: new Date(session.endAt).toISOString(),
              speakerName: session.speakerName
            }
          : undefined
      })
    )
    .toMatchObject({
      startAt: '2027-03-21T03:30:00.000Z',
      endAt: '2027-03-21T04:15:00.000Z',
      speakerName: '離線期間更新講者'
    })
  await expect
    .poll(() =>
      attendeePage.evaluate(() =>
        Number(
          localStorage.getItem('conference-checkin-update-cursor-v1') ?? '0'
        )
      )
    )
    .toBe(speakerUpdate.id)
  expect([roomUpdate.id, timeUpdate.id, speakerUpdate.id]).toEqual([
    roomUpdate.id,
    roomUpdate.id + 1,
    roomUpdate.id + 2
  ])
  await attendeeContext.close()
})

test('shows the last room after two consecutive room changes', async ({
  page,
  browser
}) => {
  await loginAsStaff(page)
  const { context: attendeeContext, page: attendeePage } =
    await openIsolatedAgenda(browser)
  await attendeeContext.setOffline(true)

  await publishSessionUpdate(page, 'room_change', { venueId: 'venue-b' })
  const lastUpdate = await publishSessionUpdate(page, 'room_change', {
    venueId: 'venue-c'
  })

  await attendeeContext.setOffline(false)
  const sessionCard = attendeePage
    .locator('.session-card')
    .filter({ hasText: 'AI 導入實戰與治理' })
  await expect(sessionCard.locator('.venue')).toHaveText('C 廳', {
    timeout: 15_000
  })
  await expect(attendeePage.locator('.update-alert')).toContainText(
    '場次已更換廳別'
  )
  await expect
    .poll(() =>
      attendeePage.evaluate(() =>
        Number(
          localStorage.getItem('conference-checkin-update-cursor-v1') ?? '0'
        )
      )
    )
    .toBe(lastUpdate.id)
  await attendeeContext.close()
})

test('does not display a duplicate notification when an event is replayed', async ({
  page,
  browser
}) => {
  await loginAsStaff(page)
  const update = await publishSessionUpdate(page, 'notice', {
    message: '議程異動重複事件測試'
  })
  const { context: attendeeContext, page: attendeePage } =
    await openIsolatedAgenda(browser)
  let replayRequests = 0
  await attendeePage.route('**/api/session-updates**', async (route) => {
    replayRequests += 1
    await route.fulfill({ json: { data: [update, update] } })
  })
  await attendeePage.reload()

  await expect(attendeePage.locator('.update-alert')).toContainText(
    '議程異動重複事件測試'
  )
  await expect(attendeePage.locator('.update-alert')).toHaveCount(1)
  await expect
    .poll(() => replayRequests, { timeout: 10_000 })
    .toBeGreaterThanOrEqual(2)
  await expect(attendeePage.locator('.update-alert')).toHaveCount(1)
  await expect
    .poll(() =>
      attendeePage.evaluate(() =>
        Number(
          localStorage.getItem('conference-checkin-update-cursor-v1') ?? '0'
        )
      )
    )
    .toBe(update.id)
  await attendeeContext.close()
})

test('syncs updates when returning to a background agenda tab', async ({
  page,
  browser
}) => {
  await loginAsStaff(page)
  const { context: attendeeContext, page: attendeePage } =
    await openIsolatedAgenda(browser)
  await expect(attendeePage.getByText('定期同步中')).toBeVisible()
  await attendeePage.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden'
    })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect
    .poll(() => attendeePage.evaluate(() => document.visibilityState))
    .toBe('hidden')

  const update = await publishSessionUpdate(page, 'notice', {
    message: '背景分頁返回同步測試'
  })
  await attendeePage.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible'
    })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect
    .poll(() => attendeePage.evaluate(() => document.visibilityState))
    .toBe('visible')

  await expect(attendeePage.locator('.update-alert')).toContainText(
    '背景分頁返回同步測試',
    { timeout: 10_000 }
  )
  await expect
    .poll(() =>
      attendeePage.evaluate(() =>
        Number(
          localStorage.getItem('conference-checkin-update-cursor-v1') ?? '0'
        )
      )
    )
    .toBe(update.id)
  await attendeeContext.close()
})

test('prevents duplicate check-in for the same attendee', async ({ page }) => {
  await loginAsStaff(page)
  await openOnSiteRegistration(page)
  const suffix = Date.now().toString().slice(-8)
  const onsiteForm = page.locator('.onsite-form')
  const checkinMessage = page.locator('.checkin-message')

  await onsiteForm.getByLabel('姓名').fill(`重複測試-${suffix}`)
  await onsiteForm.getByLabel('公司名稱').fill('重複測試公司')
  await onsiteForm.getByLabel('手機').fill(`09${suffix}`)
  await page.getByRole('button', { name: '建立並完成報到' }).click()
  await expect(checkinMessage).toContainText('報到成功')
  await expect(checkinMessage).toBeHidden({ timeout: 5_000 })

  const registrationText = await page
    .locator('.registration-result p')
    .filter({ hasText: '報名編號：' })
    .first()
    .innerText()
  const registrationCode = registrationText.replace('報名編號：', '').trim()

  await page.getByLabel('QR code 或報名編號').fill(registrationCode)
  await page.locator('.code-form').getByRole('button', { name: '報到' }).click()
  await expect(checkinMessage).toContainText('請勿重複核發識別證')
  await page.waitForTimeout(3_200)
  await expect(checkinMessage).toBeVisible()
})

test('blocks stale duplicate check-in and disables already checked-in results', async ({
  page
}) => {
  await loginAsStaff(page)
  const suffix = Date.now().toString().slice(-8)
  const name = `查詢報到-${suffix}`
  const checkinMessage = page.locator('.checkin-message')

  const createdAttendee = await page.evaluate(
    async ({ attendeeName, mobile }) => {
      const response = await fetch('/api/attendees/on-site', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: attendeeName,
          companyName: '查詢測試公司',
          mobile
        })
      })
      return (await response.json()) as {
        data: { registrationCode: string }
      }
    },
    { attendeeName: name, mobile: `09${suffix}` }
  )

  await openSearchFallback(page)
  await page.getByLabel('姓名或手機末三碼').fill(name)
  await page.getByRole('button', { name: '查詢' }).click()
  const attendeeCard = page.locator('.attendee-card', { hasText: name }).first()
  await expect(attendeeCard.getByRole('button', { name: '報到' })).toBeEnabled()

  const otherCounterCheckin = await page.evaluate(
    async ({ registrationCode }) => {
      const response = await fetch('/api/checkins', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          registrationCode,
          channel: 'qr',
          counterId: 'other-counter'
        })
      })
      return {
        status: response.status,
        result: (
          (await response.json()) as {
            data: { log: { result: string } }
          }
        ).data.log.result
      }
    },
    { registrationCode: createdAttendee.data.registrationCode }
  )
  expect(otherCounterCheckin).toEqual({ status: 200, result: 'success' })

  await attendeeCard.getByRole('button', { name: '報到' }).click()
  await expect(checkinMessage).toContainText(
    '已由先前的報到操作完成報到（可能是其他櫃台）；請勿重複核發識別證'
  )
  await expect(page.locator('.checkin-panel > .checkin-message')).toBeVisible()
  await expect(page.locator('.primary-flow .checkin-message')).toHaveCount(0)
  await expect(page.locator('.fallback-flow .checkin-message')).toHaveCount(0)

  await page.getByLabel('姓名或手機末三碼').fill(name)
  await page.getByRole('button', { name: '查詢' }).click()
  await expect(
    attendeeCard.getByRole('button', { name: '已報到' })
  ).toBeDisabled()
  await expect(
    attendeeCard.getByRole('button', { name: '補發憑證' })
  ).toBeDisabled()
})

test('queues check-in while offline and syncs after reconnect', async ({
  page
}) => {
  await loginAsStaff(page)
  await page.context().setOffline(true)

  await page.getByLabel('QR code 或報名編號').fill('REG-2026-002')
  await page.locator('.code-form').getByRole('button', { name: '報到' }).click()
  await expect(page.locator('.checkin-message')).toContainText('尚未確認')
  await expect(page.locator('.offline-queue')).toContainText(
    '1 筆尚待同步或重試'
  )
  await expect(page.locator('.offline-queue')).toContainText(
    '暫存不代表報到成功，未確認成功前請勿交付正式識別證'
  )

  await page.context().setOffline(false)
  await expect(page.locator('.offline-queue-item.success')).toContainText(
    '伺服器已確認報到成功',
    {
      timeout: 15_000
    }
  )
  await expect(page.locator('.checkin-message')).toContainText(
    '成功 1 筆、已由先前操作報到 0 筆',
    {
      timeout: 15_000
    }
  )
  await page
    .locator('.offline-queue-item.success')
    .getByRole('button', { name: '確認結果並移除' })
    .click()

  await page.context().setOffline(true)
  await page.getByLabel('QR code 或報名編號').fill('REG-2026-002')
  await page.locator('.code-form').getByRole('button', { name: '報到' }).click()
  await expect(page.locator('.checkin-message')).toContainText('尚未確認')
  await page.context().setOffline(false)
  await expect(page.locator('.offline-queue-item.duplicate')).toContainText(
    '已由先前的報到操作完成',
    {
      timeout: 15_000
    }
  )
  await expect(page.locator('.offline-queue-item.duplicate')).toContainText(
    '請勿再次核發識別證'
  )
  await page
    .locator('.offline-queue-item.duplicate')
    .getByRole('button', { name: '確認結果並移除' })
    .click()
  await expect(page.locator('.offline-queue')).toHaveCount(0)
  await expect(page.locator('.checkin-message')).toContainText(
    '已由先前操作報到 1 筆',
    {
      timeout: 15_000
    }
  )

  await page.context().setOffline(true)
  await page.getByLabel('QR code 或報名編號').fill('INVALID-OFFLINE-TICKET')
  await page.locator('.code-form').getByRole('button', { name: '報到' }).click()
  await expect(page.locator('.checkin-message')).toContainText('尚未確認')
  await page.context().setOffline(false)
  await expect(page.locator('.offline-queue-item.invalid')).toContainText(
    '找不到參加者或票券已失效',
    {
      timeout: 15_000
    }
  )
  await page
    .locator('.offline-queue-item.invalid')
    .getByRole('button', { name: '確認結果並移除' })
    .click()
})

test('restores a queued check-in after reload and syncs when reconnected', async ({
  page
}) => {
  await loginAsStaff(page)
  await page.route('**/api/checkins', (route) => route.abort())

  await page.getByLabel('QR code 或報名編號').fill('REG-2026-002')
  await page.locator('.code-form').getByRole('button', { name: '報到' }).click()
  await expect(page.locator('.offline-queue-item.pending')).toContainText(
    'REG-2026-002'
  )

  await page.unroute('**/api/checkins')
  await page.reload()
  const restoredItem = page.locator('.offline-queue-item')
  await expect(restoredItem).toHaveClass(/success|duplicate/, {
    timeout: 15_000
  })
  await expect(restoredItem).toContainText('嘗試 1 次')
})

test('retries a queue item left syncing by an interrupted request', async ({
  page
}) => {
  await loginAsStaff(page)
  await page.evaluate(() => {
    const now = new Date().toISOString()
    localStorage.setItem(
      'conference-checkin-offline-queue-v1',
      JSON.stringify([
        {
          id: crypto.randomUUID(),
          registrationCode: 'REG-2026-002',
          channel: 'qr',
          counterId: 'counter-1',
          queuedAt: now,
          status: 'syncing',
          attempts: 1,
          lastAttemptAt: now,
          lastResultMessage: '正在等待伺服器確認。',
          lastLogId: null
        }
      ])
    )
  })

  await page.reload()
  const restoredItem = page.locator('.offline-queue-item')
  await expect(restoredItem).toHaveClass(/success|duplicate/, {
    timeout: 15_000
  })
  await expect(restoredItem).toContainText('嘗試 2 次')
})

test('does not add the same ticket to the offline queue twice', async ({
  page
}) => {
  await loginAsStaff(page)
  await page.context().setOffline(true)

  for (let attempt = 0; attempt < 2; attempt += 1) {
    await page.getByLabel('QR code 或報名編號').fill('REG-2026-002')
    await page
      .locator('.code-form')
      .getByRole('button', { name: '報到' })
      .click()
    await expect(page.locator('.offline-queue-item.pending')).toContainText(
      'REG-2026-002'
    )
  }

  await expect(page.locator('.offline-queue-item')).toHaveCount(1)
  await expect
    .poll(() =>
      page.evaluate(() => {
        const queue = JSON.parse(
          localStorage.getItem('conference-checkin-offline-queue-v1') ?? '[]'
        ) as Array<{ registrationCode: string }>
        return queue.filter((item) => item.registrationCode === 'REG-2026-002')
          .length
      })
    )
    .toBe(1)
})

test('searches cached attendees offline and queues server verification', async ({
  page
}) => {
  await loginAsStaff(page)
  await expect(page.locator('.attendee-cache')).toContainText('最後同步')

  const attendee = await page.evaluate(async () => {
    const response = await fetch('/api/attendees/on-site', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: `離線查詢-${Date.now()}`,
        companyName: '離線測試公司',
        mobile: '0912345789'
      })
    })
    return (await response.json()) as {
      data: { registrationCode: string }
    }
  })
  expect(attendee.data.registrationCode).toBeTruthy()
  await page.getByRole('button', { name: '同步離線名單' }).click()
  await expect
    .poll(() =>
      page.evaluate(() => {
        const cache = localStorage.getItem(
          'conference-checkin-attendee-cache-v1'
        )
        return cache?.includes('離線測試公司')
      })
    )
    .toBe(true)
  const cachedFields = await page.evaluate(() => {
    const cache = JSON.parse(
      localStorage.getItem('conference-checkin-attendee-cache-v1') ?? '{}'
    ) as { attendees?: Array<Record<string, unknown>> }
    return Object.keys(
      cache.attendees?.find((item) => item.companyName === '離線測試公司') ?? {}
    )
  })
  expect(cachedFields.sort()).toEqual(
    ['companyName', 'mobileLast3', 'name', 'registrationCode'].sort()
  )

  await page.context().setOffline(true)
  await openSearchFallback(page)
  await page.getByLabel('姓名或手機末三碼').fill('789')
  await page.getByRole('button', { name: '查詢' }).click()
  const offlineCard = page.locator('.attendee-card', {
    hasText: '離線查詢-'
  })
  await expect(offlineCard).toContainText('離線測試公司')
  await expect(offlineCard).toContainText('手機末三碼：789')
  await expect(offlineCard).toContainText('快取報到狀態未即時更新')
  await offlineCard.getByRole('button', { name: '加入待同步報到' }).click()
  await expect(page.locator('.offline-queue-item.pending')).toContainText(
    attendee.data.registrationCode
  )
  await expect(page.locator('.checkin-message')).toContainText('尚未確認')
  await expect(page.locator('.offline-queue-item.success')).toHaveCount(0)

  await page.context().setOffline(false)
  await expect(page.locator('.offline-queue-item.success')).toContainText(
    '伺服器已確認報到成功',
    { timeout: 15_000 }
  )

  await page.getByRole('button', { name: '登出' }).click()
  await expect(
    page.getByRole('heading', { name: '登入櫃台系統' })
  ).toBeVisible()
  await expect
    .poll(() =>
      page.evaluate(() =>
        localStorage.getItem('conference-checkin-attendee-cache-v1')
      )
    )
    .toBeNull()
})

test('offline search explicitly requires syncing when no cache exists', async ({
  page
}) => {
  await loginAsStaff(page)
  await page.evaluate(() =>
    localStorage.removeItem('conference-checkin-attendee-cache-v1')
  )
  await page.context().setOffline(true)
  await openSearchFallback(page)
  await page.getByLabel('姓名或手機末三碼').fill('王小明')
  await page.getByRole('button', { name: '查詢' }).click()
  await expect(page.locator('.attendee-cache')).toContainText(
    '尚無可用名單快取；請先保持連線並同步'
  )
  await expect(page.locator('.attendee-card')).toHaveCount(0)
})

test('shows company names for same-name attendee search results', async ({
  page
}) => {
  await loginAsStaff(page)
  await openOnSiteRegistration(page)
  const base = Date.now().toString().slice(-8)
  const name = `同名測試-${base}`
  const onsiteForm = page.locator('.onsite-form')
  const checkinMessage = page.locator('.checkin-message')

  await onsiteForm.getByLabel('姓名').fill(name)
  await onsiteForm.getByLabel('公司名稱').fill('甲公司')
  await onsiteForm.getByLabel('手機').fill(`09${base}`)
  await page.getByRole('button', { name: '建立並完成報到' }).click()
  await expect(checkinMessage).toContainText('報到成功')

  await onsiteForm.getByLabel('姓名').fill(name)
  await onsiteForm.getByLabel('公司名稱').fill('乙公司')
  await onsiteForm
    .getByLabel('手機')
    .fill(`09${(Number(base) + 1).toString().padStart(8, '0')}`)
  await page.getByRole('button', { name: '建立並完成報到' }).click()
  await expect(checkinMessage).toContainText('報到成功')

  await openSearchFallback(page)
  await page.getByLabel('姓名或手機末三碼').fill(name)
  await page.getByRole('button', { name: '查詢' }).click()
  const attendeeList = page.locator('.attendee-list')
  await expect(attendeeList).toContainText('甲公司')
  await expect(attendeeList).toContainText('乙公司')

  await page.getByRole('button', { name: '同步離線名單' }).click()
  await expect
    .poll(() =>
      page.evaluate(() => {
        const cache = localStorage.getItem(
          'conference-checkin-attendee-cache-v1'
        )
        return cache?.includes('甲公司') && cache.includes('乙公司')
      })
    )
    .toBe(true)
  await page.context().setOffline(true)
  await page.getByLabel('姓名或手機末三碼').fill(name)
  await page.getByRole('button', { name: '查詢' }).click()
  const offlineAttendeeList = page.locator('[aria-label="離線名單搜尋結果"]')
  await expect(offlineAttendeeList).toContainText('甲公司')
  await expect(offlineAttendeeList).toContainText('乙公司')
  await expect(offlineAttendeeList).toContainText('快取報到狀態未即時更新')
})

test('cancels and replaces attendees, then filters the admin directory', async ({
  page
}) => {
  await loginAsStaff(page)
  const suffix = Date.now().toString().slice(-8)
  const companyName = `管理流程公司-${suffix}`
  const replacementOriginalName = `待更換參加者-${suffix}`
  const cancelledName = `待取消參加者-${suffix}`
  const notCheckedInName = `未報到參加者-${suffix}`

  const createAttendee = async (
    name: string,
    mobileSuffix: number
  ): Promise<void> => {
    const result = await page.evaluate(
      async ({ attendeeName, company, suffix: mobileTail }) => {
        const response = await fetch('/api/attendees/on-site', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: attendeeName,
            companyName: company,
            mobile: `09${mobileTail}`
          })
        })
        return {
          status: response.status
        }
      },
      {
        attendeeName: name,
        company: companyName,
        suffix: (Number(suffix) + mobileSuffix).toString().slice(-8)
      }
    )
    expect(result.status).toBe(200)
  }

  await createAttendee(replacementOriginalName, 1)
  await createAttendee(cancelledName, 2)
  await createAttendee(notCheckedInName, 3)

  await openSearchFallback(page)
  await page.getByLabel('姓名或手機末三碼').fill(replacementOriginalName)
  await page.getByRole('button', { name: '查詢' }).click()
  await page
    .locator('.attendee-card')
    .filter({ hasText: replacementOriginalName })
    .getByRole('button', { name: '更換人員' })
    .click()
  const replacementDialog = page.getByRole('dialog', { name: '更換參加者' })
  await replacementDialog.getByLabel('新參加者姓名').fill(`新參加者-${suffix}`)
  await replacementDialog.getByLabel('手機').fill(`098${suffix.slice(-7)}`)
  await replacementDialog
    .getByRole('button', { name: '確認更換並報到' })
    .click()
  await expect(page.locator('.checkin-message')).toContainText('報到成功')

  await page.getByLabel('姓名或手機末三碼').fill(replacementOriginalName)
  await page.getByRole('button', { name: '查詢' }).click()
  const replacedCard = page
    .locator('.attendee-card')
    .filter({ hasText: replacementOriginalName })
  await expect(
    replacedCard.getByRole('button', { name: '更換人員' })
  ).toBeDisabled()
  await expect(
    replacedCard.getByRole('button', { name: '取消報名' })
  ).toBeDisabled()
  await expect(
    replacedCard.getByRole('button', { name: '已更換' })
  ).toBeDisabled()
  await expect(
    replacedCard.getByRole('button', { name: '補發憑證' })
  ).toBeDisabled()

  await page.getByLabel('姓名或手機末三碼').fill(cancelledName)
  await page.getByRole('button', { name: '查詢' }).click()
  page.once('dialog', (dialog) => dialog.accept())
  await page
    .locator('.attendee-card')
    .filter({ hasText: cancelledName })
    .getByRole('button', { name: '取消報名' })
    .click()
  await expect(page.locator('.checkin-message')).toContainText('報名已取消')
  await page.getByLabel('姓名或手機末三碼').fill(cancelledName)
  await page.getByRole('button', { name: '查詢' }).click()
  const cancelledCard = page
    .locator('.attendee-card')
    .filter({ hasText: cancelledName })
  await cancelledCard.getByRole('button', { name: '報到' }).click()
  await expect(page.locator('.checkin-message')).toContainText('找不到參加者')

  await page.getByRole('button', { name: '登出' }).click()
  await expect(
    page.getByRole('heading', { name: '登入櫃台系統' })
  ).toBeVisible()
  await page.getByLabel('電子郵件').fill('admin@conference.local')
  await page.getByLabel('密碼').fill('admin1234')
  await page.getByRole('button', { name: '登入' }).click()
  await page.getByRole('button', { name: '名單查閱' }).click()
  await expect(page.getByRole('heading', { name: '名單查閱' })).toBeVisible()

  const keyword = page.getByLabel('關鍵字')
  const status = page.getByLabel('名單狀態')
  const checkin = page.getByLabel('報到狀態')
  const applyFilters = page.getByRole('button', { name: '套用篩選' })

  await keyword.fill(companyName)
  await status.selectOption('cancelled')
  await applyFilters.click()
  await expect(page.locator('.attendee-card')).toHaveCount(1)
  await expect(page.locator('.attendee-card').first()).toContainText(
    cancelledName
  )
  await expect(page.locator('.attendee-card').first()).toContainText('已取消')

  await status.selectOption('replaced')
  await applyFilters.click()
  await expect(page.locator('.attendee-card')).toHaveCount(1)
  await expect(page.locator('.attendee-card').first()).toContainText(
    replacementOriginalName
  )
  await expect(page.locator('.attendee-card').first()).toContainText('已更換')

  await keyword.fill(`新參加者-${suffix}`)
  await status.selectOption('registered')
  await checkin.selectOption('checked_in')
  await applyFilters.click()
  await expect(page.locator('.attendee-card')).toHaveCount(1)
  await expect(page.locator('.attendee-card').first()).toContainText('已報到')

  await keyword.fill(notCheckedInName)
  await checkin.selectOption('not_checked_in')
  await applyFilters.click()
  await expect(page.locator('.attendee-card')).toHaveCount(1)
  await expect(page.locator('.attendee-card').first()).toContainText(
    '未報到參加者'
  )
  await expect(page.locator('.attendee-card').first()).toContainText('未報到')
})

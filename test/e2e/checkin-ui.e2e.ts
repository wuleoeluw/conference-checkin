import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

async function openCheckin(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: '櫃台報到' }).click()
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

  const registrationText = await page
    .locator('.registration-result p')
    .filter({ hasText: '報名編號：' })
    .first()
    .innerText()
  const registrationCode = registrationText.replace('報名編號：', '').trim()

  await page.getByLabel('QR code 或報名編號').fill(registrationCode)
  await page.locator('.code-form').getByRole('button', { name: '報到' }).click()
  await expect(checkinMessage).toContainText('不可重複報到')
})

test('allows checking in from search results and blocks duplicate follow-up', async ({
  page
}) => {
  await loginAsStaff(page)
  await openOnSiteRegistration(page)
  const suffix = Date.now().toString().slice(-8)
  const name = `查詢報到-${suffix}`
  const onsiteForm = page.locator('.onsite-form')
  const checkinMessage = page.locator('.checkin-message')

  await onsiteForm.getByLabel('姓名').fill(name)
  await onsiteForm.getByLabel('公司名稱').fill('查詢測試公司')
  await onsiteForm.getByLabel('手機').fill(`09${suffix}`)
  await page.getByRole('button', { name: '建立並完成報到' }).click()
  await expect(checkinMessage).toContainText('報到成功')

  await openSearchFallback(page)
  await page.getByLabel('姓名或手機末三碼').fill(name)
  await page.getByRole('button', { name: '查詢' }).click()
  const attendeeCard = page.locator('.attendee-card', { hasText: name }).first()
  await attendeeCard.getByRole('button', { name: '報到' }).click()
  await expect(checkinMessage).toContainText('不可重複報到')
})

test('queues check-in while offline and syncs after reconnect', async ({
  page
}) => {
  await loginAsStaff(page)
  await page.context().setOffline(true)

  await page.getByLabel('QR code 或報名編號').fill('REG-2026-002')
  await page.locator('.code-form').getByRole('button', { name: '報到' }).click()
  await expect(page.locator('.checkin-message')).toContainText('報到已暫存')
  await expect(page.locator('.offline-queue')).toContainText(
    '已暫存 1 筆離線報到'
  )

  await page.context().setOffline(false)
  await expect(page.locator('.checkin-message')).toContainText('已全部同步', {
    timeout: 15_000
  })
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
})

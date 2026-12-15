import type { Attendee } from '~/types/conference'
import { readableApiError } from '~/utils/api-error'

type CheckinChannel = 'qr' | 'name' | 'mobile'

interface QueuedCheckin {
  id: string
  registrationCode: string
  channel: CheckinChannel
  counterId: string
  queuedAt: string
}

const CHECKIN_QUEUE_KEY = 'conference-checkin-offline-queue-v1'

export function useCheckin(initialCounterId: string) {
  const counterId = ref(initialCounterId)
  const checkinCode = ref('')
  const searchQuery = ref('')
  const searchResults = ref<Attendee[]>([])
  const searching = ref(false)
  const checkingIn = ref(false)
  const checkinMessage = ref('')
  const checkinMessageType = ref<'success' | 'duplicate' | 'error' | ''>('')
  const onSiteForm = reactive({
    name: '',
    companyName: '',
    mobile: '',
    email: ''
  })
  const registering = ref(false)
  const registeredAttendee = ref<Attendee | null>(null)
  const ticketAttendee = ref<Attendee | null>(null)
  const replacingAttendee = ref<Attendee | null>(null)
  const replacementForm = reactive({
    name: '',
    mobile: '',
    email: '',
    reason: ''
  })
  const replacing = ref(false)
  const cancelling = ref(false)
  const queuedCheckins = ref<QueuedCheckin[]>([])
  const syncingQueue = ref(false)

  function clearMessage(): void {
    checkinMessage.value = ''
    checkinMessageType.value = ''
  }

  function saveQueue(): void {
    localStorage.setItem(
      CHECKIN_QUEUE_KEY,
      JSON.stringify(queuedCheckins.value)
    )
  }

  function loadQueue(): void {
    try {
      queuedCheckins.value = JSON.parse(
        localStorage.getItem(CHECKIN_QUEUE_KEY) ?? '[]'
      ) as QueuedCheckin[]
    } catch {
      queuedCheckins.value = []
    }
  }

  function queueCheckin(
    registrationCode: string,
    channel: CheckinChannel
  ): void {
    const duplicate = queuedCheckins.value.some(
      (item) =>
        item.registrationCode === registrationCode &&
        item.counterId === (counterId.value.trim() || 'counter-unknown')
    )
    if (duplicate) return
    queuedCheckins.value.push({
      id: crypto.randomUUID(),
      registrationCode,
      channel,
      counterId: counterId.value.trim() || 'counter-unknown',
      queuedAt: new Date().toISOString()
    })
    saveQueue()
  }

  async function searchAttendees(): Promise<void> {
    const query = searchQuery.value.trim()
    if (!query) {
      searchResults.value = []
      return
    }
    searching.value = true
    clearMessage()
    try {
      const response = await $fetch<{ data: Attendee[] }>(
        `/api/attendees/search?q=${encodeURIComponent(query)}`
      )
      searchResults.value = response.data
    } catch (error) {
      searchResults.value = []
      checkinMessage.value = readableApiError(error, '參加者查詢失敗，請重試。')
      checkinMessageType.value = 'error'
    } finally {
      searching.value = false
    }
  }

  async function submitCheckin(
    registrationCode: string,
    channel: CheckinChannel
  ): Promise<void> {
    const code = registrationCode.trim()
    if (!code) return
    checkingIn.value = true
    clearMessage()
    try {
      const response = await $fetch<{
        data: { attendee: Attendee | null; log: { result: string } }
      }>('/api/checkins', {
        method: 'POST',
        body: {
          registrationCode: code,
          channel,
          counterId: counterId.value.trim() || 'counter-unknown'
        }
      })
      if (response.data.log.result === 'success') {
        checkinMessage.value = `${response.data.attendee?.name ?? '參加者'} 報到成功`
        checkinMessageType.value = 'success'
        checkinCode.value = ''
        if (channel === 'name' || channel === 'mobile') {
          searchQuery.value = ''
          searchResults.value = []
        }
      } else if (response.data.log.result === 'duplicate') {
        checkinMessage.value = `${response.data.attendee?.name ?? '參加者'} 已完成報到，不可重複報到`
        checkinMessageType.value = 'duplicate'
        checkinCode.value = ''
        if (channel === 'name' || channel === 'mobile') {
          searchQuery.value = ''
          searchResults.value = []
        }
      }
    } catch (error) {
      const statusCode =
        typeof error === 'object' && error !== null && 'statusCode' in error
          ? error.statusCode
          : null
      checkinMessage.value =
        statusCode === 404
          ? '找不到參加者'
          : readableApiError(error, '報到失敗，請重試')
      checkinMessageType.value = 'error'
      if (
        !navigator.onLine ||
        (!statusCode && !(error as Error)?.message?.includes('401'))
      ) {
        queueCheckin(code, channel)
        checkinMessage.value = '網路中斷，報到已暫存，恢復連線後會自動送出。'
        checkinMessageType.value = 'duplicate'
        checkinCode.value = ''
        if (channel === 'name' || channel === 'mobile') {
          searchQuery.value = ''
          searchResults.value = []
        }
      }
    } finally {
      checkingIn.value = false
    }
  }

  async function syncQueuedCheckins(): Promise<void> {
    if (
      !navigator.onLine ||
      syncingQueue.value ||
      !queuedCheckins.value.length
    ) {
      return
    }
    syncingQueue.value = true
    const pending = [...queuedCheckins.value]
    for (const item of pending) {
      try {
        const response = await $fetch<{
          data: { log: { result: string }; attendee: Attendee | null }
        }>('/api/checkins', {
          method: 'POST',
          body: {
            registrationCode: item.registrationCode,
            channel: item.channel,
            counterId: item.counterId
          }
        })
        if (
          response.data.log.result === 'success' ||
          response.data.log.result === 'duplicate'
        ) {
          queuedCheckins.value = queuedCheckins.value.filter(
            (queued) => queued.id !== item.id
          )
          saveQueue()
        }
      } catch {
        // Keep failed entries for the next online event.
      }
    }
    syncingQueue.value = false
    checkinMessage.value = queuedCheckins.value.length
      ? `仍有 ${queuedCheckins.value.length} 筆報到等待同步。`
      : '離線暫存報到已全部同步。'
    checkinMessageType.value = queuedCheckins.value.length
      ? 'duplicate'
      : 'success'
  }

  async function registerOnSite(): Promise<void> {
    if (!onSiteForm.companyName.trim()) {
      checkinMessage.value = '公司名稱為必填，請先輸入。'
      checkinMessageType.value = 'error'
      return
    }

    registering.value = true
    registeredAttendee.value = null
    clearMessage()
    try {
      const response = await $fetch<{ data: Attendee }>(
        '/api/attendees/on-site',
        {
          method: 'POST',
          body: {
            name: onSiteForm.name,
            companyName: onSiteForm.companyName,
            mobile: onSiteForm.mobile,
            email: onSiteForm.email || null
          }
        }
      )
      registeredAttendee.value = response.data
      checkinCode.value = response.data.registrationCode
      searchQuery.value = response.data.name
      await submitCheckin(response.data.registrationCode, 'name')
      Object.assign(onSiteForm, {
        name: '',
        companyName: '',
        mobile: '',
        email: ''
      })
    } catch (error) {
      checkinMessage.value = readableApiError(error, '現場報名失敗，請重試。')
      checkinMessageType.value = 'error'
    } finally {
      registering.value = false
    }
  }

  function beginReplacement(attendee: Attendee): void {
    replacingAttendee.value = attendee
    Object.assign(replacementForm, {
      name: '',
      mobile: '',
      email: '',
      reason: ''
    })
    clearMessage()
  }

  async function replaceSelectedAttendee(): Promise<void> {
    const original = replacingAttendee.value
    if (!original) return
    replacing.value = true
    clearMessage()
    try {
      const response = await $fetch<{
        data: {
          originalAttendee: Attendee
          replacement: Attendee
          replacementRecord: { id: string }
        }
      }>(`/api/attendees/${original.id}/replace`, {
        method: 'POST',
        body: {
          name: replacementForm.name,
          mobile: replacementForm.mobile,
          email: replacementForm.email || null,
          reason: replacementForm.reason || undefined
        }
      })
      checkinCode.value = response.data.replacement.registrationCode
      searchQuery.value = response.data.replacement.name
      searchResults.value = [response.data.replacement]
      await submitCheckin(response.data.replacement.registrationCode, 'name')
      registeredAttendee.value = response.data.replacement
      replacingAttendee.value = null
    } catch (error) {
      checkinMessage.value = readableApiError(error, '更換參加者失敗，請重試。')
      checkinMessageType.value = 'error'
    } finally {
      replacing.value = false
    }
  }

  async function cancelRegistration(attendee: Attendee): Promise<void> {
    if (
      !window.confirm(`確認取消 ${attendee.name} 的報名嗎？此操作無法復原。`)
    ) {
      return
    }
    cancelling.value = true
    clearMessage()
    try {
      const response = await $fetch<{ data: Attendee }>(
        `/api/attendees/${attendee.id}/cancel`,
        { method: 'POST' }
      )
      searchResults.value = [response.data]
      ticketAttendee.value = null
      checkinMessage.value = `${response.data.name} 的報名已取消`
      checkinMessageType.value = 'success'
    } catch (error) {
      checkinMessage.value = readableApiError(error, '取消報名失敗，請重試。')
      checkinMessageType.value = 'error'
    } finally {
      cancelling.value = false
    }
  }

  return {
    counterId,
    checkinCode,
    searchQuery,
    searchResults,
    searching,
    checkingIn,
    checkinMessage,
    checkinMessageType,
    onSiteForm,
    registering,
    registeredAttendee,
    ticketAttendee,
    replacingAttendee,
    replacementForm,
    replacing,
    cancelling,
    queuedCheckins,
    syncingQueue,
    loadQueue,
    syncQueuedCheckins,
    searchAttendees,
    submitCheckin,
    registerOnSite,
    beginReplacement,
    replaceSelectedAttendee,
    cancelRegistration
  }
}

import { onScopeDispose, watch } from 'vue'
import type { Attendee, OfflineAttendee } from '~/types/conference'
import { readableApiError } from '../utils/api-error'
import {
  readOfflineAttendeeCache,
  searchOfflineAttendees,
  writeOfflineAttendeeCache,
  type StoredOfflineAttendeeCache
} from '../utils/offline-attendee-cache'

type CheckinChannel = 'qr' | 'name' | 'mobile'
type QueueStatus =
  'pending' | 'syncing' | 'success' | 'duplicate' | 'invalid' | 'error'

type StoredQueueCheckin = Partial<QueuedCheckin> &
  Pick<
    QueuedCheckin,
    'id' | 'registrationCode' | 'channel' | 'counterId' | 'queuedAt'
  >

interface QueuedCheckin {
  id: string
  registrationCode: string
  channel: CheckinChannel
  counterId: string
  queuedAt: string
  status: QueueStatus
  attempts: number
  lastAttemptAt: string | null
  lastResultMessage: string
  lastLogId: string | null
}

function isStoredQueueCheckin(value: unknown): value is StoredQueueCheckin {
  if (typeof value !== 'object' || value === null) return false
  const item = value as Record<string, unknown>
  return (
    typeof item.id === 'string' &&
    typeof item.registrationCode === 'string' &&
    (item.channel === 'qr' ||
      item.channel === 'name' ||
      item.channel === 'mobile') &&
    typeof item.counterId === 'string' &&
    typeof item.queuedAt === 'string'
  )
}

function isQueueStatus(value: unknown): value is QueueStatus {
  return (
    value === 'pending' ||
    value === 'syncing' ||
    value === 'success' ||
    value === 'duplicate' ||
    value === 'invalid' ||
    value === 'error'
  )
}

const CHECKIN_QUEUE_KEY = 'conference-checkin-offline-queue-v1'

export function useCheckin(initialCounterId: string) {
  const counterId = ref(initialCounterId)
  const checkinCode = ref('')
  const searchQuery = ref('')
  const searchResults = ref<Attendee[]>([])
  const offlineSearchResults = ref<OfflineAttendee[]>([])
  const usingOfflineSearch = ref(false)
  const searching = ref(false)
  const offlineAttendeeCache = ref<StoredOfflineAttendeeCache | null>(null)
  const syncingAttendeeCache = ref(false)
  const attendeeCacheError = ref('')
  const checkingIn = ref(false)
  const checkinMessage = ref('')
  const checkinMessageType = ref<
    'success' | 'duplicate' | 'error' | 'pending' | ''
  >('')
  let successMessageTimeout: ReturnType<typeof setTimeout> | null = null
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
  const pendingCheckinCount = computed(
    () =>
      queuedCheckins.value.filter((item) =>
        ['pending', 'syncing', 'error'].includes(item.status)
      ).length
  )

  function clearMessage(): void {
    if (successMessageTimeout) {
      clearTimeout(successMessageTimeout)
      successMessageTimeout = null
    }
    checkinMessage.value = ''
    checkinMessageType.value = ''
  }

  watch([checkinMessage, checkinMessageType], ([message, type]) => {
    if (successMessageTimeout) {
      clearTimeout(successMessageTimeout)
      successMessageTimeout = null
    }
    if (!message || type !== 'success') return

    successMessageTimeout = setTimeout(() => {
      successMessageTimeout = null
      clearMessage()
    }, 3000)
  })

  onScopeDispose(() => {
    if (successMessageTimeout) clearTimeout(successMessageTimeout)
  })

  function saveQueue(): void {
    localStorage.setItem(
      CHECKIN_QUEUE_KEY,
      JSON.stringify(queuedCheckins.value)
    )
  }

  function loadQueue(): void {
    try {
      const saved = JSON.parse(
        localStorage.getItem(CHECKIN_QUEUE_KEY) ?? '[]'
      ) as unknown
      queuedCheckins.value = Array.isArray(saved)
        ? saved.filter(isStoredQueueCheckin).map((item) => {
            const previousStatus = isQueueStatus(item.status)
              ? item.status
              : 'pending'
            const interrupted = previousStatus === 'syncing'
            return {
              id: item.id,
              registrationCode: item.registrationCode,
              channel: item.channel,
              counterId: item.counterId,
              queuedAt: item.queuedAt,
              status: interrupted ? 'pending' : previousStatus,
              attempts:
                typeof item.attempts === 'number' &&
                Number.isInteger(item.attempts) &&
                item.attempts >= 0
                  ? item.attempts
                  : 0,
              lastAttemptAt:
                typeof item.lastAttemptAt === 'string'
                  ? item.lastAttemptAt
                  : null,
              lastResultMessage: interrupted
                ? '上次同步中斷，尚未取得伺服器確認。'
                : (item.lastResultMessage ?? '尚未取得伺服器確認。'),
              lastLogId:
                typeof item.lastLogId === 'string' ? item.lastLogId : null
            }
          })
        : []
    } catch {
      queuedCheckins.value = []
    }
  }

  function loadOfflineAttendeeCache(): void {
    offlineAttendeeCache.value = readOfflineAttendeeCache()
  }

  async function syncOfflineAttendeeCache(): Promise<void> {
    if (!navigator.onLine || syncingAttendeeCache.value) return
    syncingAttendeeCache.value = true
    attendeeCacheError.value = ''
    try {
      const response = await $fetch<{
        data: OfflineAttendee[]
        syncedAt: string
      }>('/api/attendees/offline-cache')
      const cache = { attendees: response.data, syncedAt: response.syncedAt }
      writeOfflineAttendeeCache(cache)
      offlineAttendeeCache.value = cache
    } catch (error) {
      attendeeCacheError.value = readableApiError(
        error,
        '名單同步失敗；請確認網路後重試。'
      )
    } finally {
      syncingAttendeeCache.value = false
    }
  }

  function queueCheckin(
    registrationCode: string,
    channel: CheckinChannel
  ): void {
    const duplicate = queuedCheckins.value.some(
      (item) =>
        item.registrationCode === registrationCode &&
        item.counterId === (counterId.value.trim() || 'counter-unknown') &&
        ['pending', 'syncing', 'error'].includes(item.status)
    )
    if (duplicate) return
    queuedCheckins.value.push({
      id: crypto.randomUUID(),
      registrationCode,
      channel,
      counterId: counterId.value.trim() || 'counter-unknown',
      queuedAt: new Date().toISOString(),
      status: 'pending',
      attempts: 0,
      lastAttemptAt: null,
      lastResultMessage: '尚未取得伺服器確認；目前不算完成報到。',
      lastLogId: null
    })
    saveQueue()
  }

  function removeOfflineSearchResult(registrationCode: string): boolean {
    const previousLength = offlineSearchResults.value.length
    offlineSearchResults.value = offlineSearchResults.value.filter(
      (attendee) => attendee.registrationCode !== registrationCode
    )
    return offlineSearchResults.value.length !== previousLength
  }

  async function searchAttendees(): Promise<void> {
    const query = searchQuery.value.trim()
    if (!query) {
      searchResults.value = []
      offlineSearchResults.value = []
      return
    }
    searching.value = true
    clearMessage()
    searchResults.value = []
    offlineSearchResults.value = []
    try {
      if (!navigator.onLine) {
        loadOfflineAttendeeCache()
        usingOfflineSearch.value = true
        offlineSearchResults.value = offlineAttendeeCache.value
          ? searchOfflineAttendees(offlineAttendeeCache.value.attendees, query)
          : []
        return
      }

      usingOfflineSearch.value = false
      const response = await $fetch<{ data: Attendee[] }>(
        `/api/attendees/search?q=${encodeURIComponent(query)}`
      )
      searchResults.value = response.data
    } catch (error) {
      const statusCode =
        typeof error === 'object' && error !== null && 'statusCode' in error
          ? error.statusCode
          : null
      if (!navigator.onLine || statusCode === null) {
        loadOfflineAttendeeCache()
        usingOfflineSearch.value = true
        offlineSearchResults.value = offlineAttendeeCache.value
          ? searchOfflineAttendees(offlineAttendeeCache.value.attendees, query)
          : []
      } else {
        checkinMessage.value = readableApiError(
          error,
          '參加者查詢失敗，請重試。'
        )
        checkinMessageType.value = 'error'
      }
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
      const checkedInAttendee = response.data.attendee
      if (checkedInAttendee) {
        searchResults.value = searchResults.value.map((attendee) =>
          attendee.id === checkedInAttendee.id ? checkedInAttendee : attendee
        )
      }
      if (response.data.log.result === 'success') {
        checkinMessage.value = `${response.data.attendee?.name ?? '參加者'} 報到成功`
        checkinMessageType.value = 'success'
        checkinCode.value = ''
        if (channel === 'name' || channel === 'mobile') {
          if (!removeOfflineSearchResult(code)) {
            searchQuery.value = ''
            searchResults.value = []
          }
        }
      } else if (response.data.log.result === 'duplicate') {
        checkinMessage.value = `${response.data.attendee?.name ?? '參加者'} 已由先前的報到操作完成報到（可能是其他櫃台）；請勿重複核發識別證。`
        checkinMessageType.value = 'duplicate'
        checkinCode.value = ''
        if (channel === 'name' || channel === 'mobile') {
          if (!removeOfflineSearchResult(code)) {
            searchQuery.value = ''
            searchResults.value = []
          }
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
        const wasOfflineSearchResult =
          (channel === 'name' || channel === 'mobile') &&
          removeOfflineSearchResult(code)
        checkinMessage.value =
          '網路中斷，報到尚未確認。恢復連線後會送出核對；伺服器確認成功前不算完成報到，請勿交付正式識別證。'
        checkinMessageType.value = 'pending'
        checkinCode.value = ''
        if (channel === 'name' || channel === 'mobile') {
          if (!wasOfflineSearchResult) {
            searchQuery.value = ''
            searchResults.value = []
          }
        }
      }
    } finally {
      checkingIn.value = false
    }
  }

  async function syncQueuedCheckins(targetId?: string): Promise<void> {
    if (
      !navigator.onLine ||
      syncingQueue.value ||
      !queuedCheckins.value.some(
        (item) =>
          (!targetId || item.id === targetId) &&
          ['pending', 'error'].includes(item.status)
      )
    ) {
      return
    }
    syncingQueue.value = true
    const pending = queuedCheckins.value.filter(
      (item) =>
        (!targetId || item.id === targetId) &&
        ['pending', 'error'].includes(item.status)
    )
    try {
      for (const item of pending) {
        item.status = 'syncing'
        item.attempts += 1
        item.lastAttemptAt = new Date().toISOString()
        item.lastResultMessage = '正在等待伺服器確認。'
        saveQueue()
        try {
          const response = await $fetch<{
            data: {
              log: { id: string; result: string }
              attendee: Attendee | null
            }
          }>('/api/checkins', {
            method: 'POST',
            body: {
              registrationCode: item.registrationCode,
              channel: item.channel,
              counterId: item.counterId
            }
          })
          item.lastLogId = response.data.log.id
          const attendeeName = response.data.attendee?.name ?? '參加者'
          if (response.data.log.result === 'success') {
            item.status = 'success'
            item.lastResultMessage = `${attendeeName}：伺服器已確認報到成功。`
          } else if (response.data.log.result === 'duplicate') {
            item.status = 'duplicate'
            item.lastResultMessage =
              `${attendeeName}：此票已由先前的報到操作完成（可能是其他櫃台）。` +
              '請勿再次核發識別證，並核對該櫃台／人員紀錄。'
          } else if (response.data.log.result === 'not_found') {
            item.status = 'invalid'
            item.lastResultMessage =
              '無效或已取消的票券；請核對名單並聯絡主管。'
          } else {
            item.status = 'error'
            item.lastResultMessage = `伺服器回傳未預期結果：${response.data.log.result}`
          }
        } catch (error) {
          const statusCode =
            typeof error === 'object' && error !== null && 'statusCode' in error
              ? error.statusCode
              : null
          if (statusCode === 404) {
            item.status = 'invalid'
            item.lastResultMessage =
              '找不到參加者或票券已失效；請核對名單並聯絡主管。'
          } else {
            item.status = 'error'
            item.lastResultMessage = readableApiError(
              error,
              '同步失敗，尚未取得伺服器確認。'
            )
          }
        }
        saveQueue()
      }
    } finally {
      syncingQueue.value = false
    }
    const completed = pending.filter((item) =>
      ['success', 'duplicate', 'invalid'].includes(item.status)
    )
    const successful = completed.filter(
      (item) => item.status === 'success'
    ).length
    const duplicates = completed.filter(
      (item) => item.status === 'duplicate'
    ).length
    const invalid = completed.filter((item) => item.status === 'invalid').length
    const failed = pending.filter((item) => item.status === 'error').length
    checkinMessage.value =
      `本次同步結果：成功 ${successful} 筆、已由先前操作報到 ${duplicates} 筆、無效票券 ${invalid} 筆、待重試 ${failed} 筆。` +
      '請逐筆確認結果；重複報到不可視為本櫃台成功。'
    checkinMessageType.value = failed ? 'pending' : 'success'
  }

  function acknowledgeQueuedCheckin(id: string): void {
    const item = queuedCheckins.value.find((queued) => queued.id === id)
    if (!item || !['success', 'duplicate', 'invalid'].includes(item.status)) {
      return
    }
    queuedCheckins.value = queuedCheckins.value.filter(
      (queued) => queued.id !== id
    )
    saveQueue()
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
    if (attendee.status !== 'registered' || attendee.checkinAt !== null) {
      checkinMessage.value = '已報到、取消或更換的參加者不可再次更換。'
      checkinMessageType.value = 'error'
      return
    }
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
    if (original.status !== 'registered' || original.checkinAt !== null) {
      replacingAttendee.value = null
      checkinMessage.value = '已報到、取消或更換的參加者不可再次更換。'
      checkinMessageType.value = 'error'
      return
    }
    replacing.value = true
    clearMessage()
    let replacement: Attendee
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
      replacement = response.data.replacement
    } catch (error) {
      checkinMessage.value = readableApiError(error, '更換參加者失敗，請重試。')
      checkinMessageType.value = 'error'
      replacing.value = false
      return
    }

    checkinCode.value = replacement.registrationCode
    searchQuery.value = replacement.name
    searchResults.value = [replacement]
    registeredAttendee.value = replacement
    replacingAttendee.value = null
    try {
      await submitCheckin(replacement.registrationCode, 'name')
    } catch (error) {
      checkinMessage.value = readableApiError(
        error,
        '報到請求失敗，請重新核對。'
      )
      checkinMessageType.value = 'error'
    } finally {
      if (checkinMessageType.value === 'pending') {
        checkinMessage.value =
          `換人已完成，但新參加者報到尚未確認。${checkinMessage.value}` +
          '伺服器確認報到成功前不得發放識別證。'
      } else if (checkinMessageType.value === 'error') {
        checkinMessage.value =
          `換人已完成，但新參加者報到失敗或尚未確認。${checkinMessage.value}` +
          '請重新查詢並核對報到狀態；伺服器確認成功前不得發放識別證。'
      } else if (checkinMessageType.value === 'duplicate') {
        checkinMessage.value = `換人已完成；${checkinMessage.value}`
      }
      if (
        checkinMessageType.value === 'pending' ||
        checkinMessageType.value === 'error'
      ) {
        searchQuery.value = replacement.name
        searchResults.value = [replacement]
      }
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
    offlineSearchResults,
    usingOfflineSearch,
    searching,
    offlineAttendeeCache,
    syncingAttendeeCache,
    attendeeCacheError,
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
    pendingCheckinCount,
    syncingQueue,
    loadQueue,
    loadOfflineAttendeeCache,
    syncOfflineAttendeeCache,
    syncQueuedCheckins,
    acknowledgeQueuedCheckin,
    searchAttendees,
    submitCheckin,
    registerOnSite,
    beginReplacement,
    replaceSelectedAttendee,
    cancelRegistration
  }
}

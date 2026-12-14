import type { AuthStaff } from '~/types/conference'

interface FetchErrorLike {
  data?: {
    statusMessage?: string
    message?: string
  }
}

export function readableApiError(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null) {
    const fetchError = error as FetchErrorLike
    return (
      fetchError.data?.statusMessage ||
      fetchError.data?.message ||
      (error instanceof Error ? error.message : fallback)
    )
  }
  return fallback
}

export function useStaffAuth() {
  const staff = ref<AuthStaff | null>(null)
  const loading = ref(true)

  async function refresh(): Promise<void> {
    loading.value = true
    try {
      const response = await $fetch<{ data: AuthStaff }>('/api/auth/me')
      staff.value = response.data
    } catch {
      staff.value = null
    } finally {
      loading.value = false
    }
  }

  async function login(email: string, password: string): Promise<void> {
    try {
      const response = await $fetch<{ data: AuthStaff }>('/api/auth/login', {
        method: 'POST',
        body: { email, password }
      })
      staff.value = response.data
    } catch (error) {
      throw new Error(readableApiError(error, '登入失敗，請重試。'))
    }
  }

  async function logout(): Promise<void> {
    await $fetch('/api/auth/logout', { method: 'POST' })
    staff.value = null
  }

  return { staff, loading, refresh, login, logout }
}

import type { AuthStaff } from '~/types/conference'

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
    const response = await $fetch<{ data: AuthStaff }>('/api/auth/login', {
      method: 'POST',
      body: { email, password }
    })
    staff.value = response.data
  }

  async function logout(): Promise<void> {
    await $fetch('/api/auth/logout', { method: 'POST' })
    staff.value = null
  }

  return { staff, loading, refresh, login, logout }
}

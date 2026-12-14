<script setup lang="ts">
import { readableApiError } from '~/utils/api-error'

const props = defineProps<{
  // Parameter names document the callback contract consumed by this component.
  // eslint-disable-next-line no-unused-vars
  login: (email: string, password: string) => Promise<void>
}>()
const email = ref('staff-001@local.invalid')
const password = ref('')
const submitting = ref(false)
const errorMessage = ref('')

async function submit(): Promise<void> {
  submitting.value = true
  errorMessage.value = ''
  try {
    await props.login(email.value.trim(), password.value)
  } catch (error) {
    errorMessage.value = readableApiError(error, '登入失敗，請重試。')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <section class="login-panel">
    <header class="topbar">
      <div>
        <p class="eyebrow">工作人員專用</p>
        <h1>登入櫃台系統</h1>
      </div>
    </header>
    <form class="login-form" @submit.prevent="submit">
      <label>
        Email
        <input v-model="email" type="email" autocomplete="username" required />
      </label>
      <label>
        密碼
        <input
          v-model="password"
          type="password"
          autocomplete="current-password"
          required
        />
      </label>
      <button type="submit" :disabled="submitting">
        {{ submitting ? '登入中' : '登入' }}
      </button>
      <p v-if="errorMessage" role="alert">{{ errorMessage }}</p>
    </form>
  </section>
</template>

<style scoped>
.login-form {
  display: grid;
  gap: 14px;
  padding: 16px;
  border: 1px solid #e2e6ed;
  border-radius: 14px;
  background: #fff;
}

.login-form label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: #69738a;
  font-size: 13px;
  font-weight: 700;
}

.login-form input {
  min-height: 46px;
  padding: 10px 12px;
  border: 1px solid #ccd3df;
  border-radius: 10px;
  font-size: 16px;
}

.login-form button {
  min-height: 48px;
  border: 0;
  border-radius: 11px;
  color: #fff;
  background: #1f6f4a;
  font-weight: 800;
}

.login-form p {
  margin: 0;
  color: #8f1d2c;
}
</style>

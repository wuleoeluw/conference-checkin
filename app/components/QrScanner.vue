<script setup lang="ts">
import { onBeforeUnmount } from 'vue'
import type { Html5Qrcode } from 'html5-qrcode'
import { readableApiError } from '~/utils/api-error'

defineProps<{ disabled?: boolean }>()
const emit = defineEmits<{ scanned: [code: string] }>()
const scanner = shallowRef<Html5Qrcode | null>(null)
const scanning = ref(false)
const errorMessage = ref('')

async function stop(): Promise<void> {
  if (!scanner.value) return
  try {
    await scanner.value.stop()
  } catch {
    // Scanner state is handled in the cleanup below.
  } finally {
    scanner.value.clear()
    scanner.value = null
    scanning.value = false
  }
}

async function toggle(): Promise<void> {
  errorMessage.value = ''
  if (scanning.value) {
    await stop()
    return
  }
  try {
    const { Html5Qrcode } = await import('html5-qrcode')
    const instance = new Html5Qrcode('checkin-qr-reader')
    scanner.value = instance
    scanning.value = true
    await instance.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 260, height: 260 }, aspectRatio: 1 },
      async (decodedText) => {
        await stop()
        emit('scanned', decodedText)
      },
      () => {}
    )
  } catch (error) {
    await stop()
    errorMessage.value = `無法開啟相機：${readableApiError(
      error,
      '請確認瀏覽器權限。'
    )}`
  }
}

onBeforeUnmount(stop)
</script>

<template>
  <div>
    <button
      type="button"
      class="scanner-toggle"
      :disabled="disabled"
      @click="toggle"
    >
      {{ scanning ? '關閉相機' : '開啟相機掃描 QR code' }}
    </button>
    <div
      v-show="scanning"
      id="checkin-qr-reader"
      class="qr-reader"
      aria-label="QR code 相機掃描區"
    ></div>
    <p v-if="errorMessage" class="scanner-error" role="alert">
      {{ errorMessage }}
    </p>
  </div>
</template>

<style scoped>
.scanner-toggle {
  width: 100%;
  min-height: 44px;
  margin: 8px 0;
  border: 1px solid #1f6f4a;
  border-radius: 10px;
  color: #1f6f4a;
  background: #fff;
  font-weight: 800;
}

.qr-reader {
  overflow: hidden;
  width: 100%;
  max-width: 320px;
  margin: 8px auto 12px;
  border: 2px solid #1f6f4a;
  border-radius: 14px;
  background: #172033;
}

.scanner-error {
  margin: 8px 0;
  color: #8f1d2c;
  font-size: 13px;
  font-weight: 700;
}
</style>

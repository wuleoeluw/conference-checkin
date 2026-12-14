<script setup lang="ts">
import { readableApiError } from '~/utils/api-error'

interface PreviewRecord {
  record: {
    registrationCode?: string
    name: string
    companyName: string
    mobile: string
    email: string | null
  }
  action: 'create' | 'update' | 'unchanged' | 'conflict'
  message?: string
}

const csvText = ref('')
const fileName = ref('')
const preview = ref<PreviewRecord[]>([])
const previewing = ref(false)
const importing = ref(false)
const message = ref('')
const messageType = ref<'success' | 'error' | ''>('')

async function selectFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  fileName.value = file.name
  csvText.value = await file.text()
  preview.value = []
  message.value = ''
  messageType.value = ''
}

async function previewImport(): Promise<void> {
  previewing.value = true
  preview.value = []
  message.value = ''
  messageType.value = ''
  try {
    const response = await $fetch<{
      data: PreviewRecord[]
      conflicts: number
    }>('/api/import/attendees/preview', {
      method: 'POST',
      body: { csv: csvText.value }
    })
    preview.value = response.data
    const created = preview.value.filter(
      (item) => item.action === 'create'
    ).length
    const updated = preview.value.filter(
      (item) => item.action === 'update'
    ).length
    message.value = response.conflicts
      ? `找到 ${response.conflicts} 筆衝突，請修正後再匯入。`
      : `驗證成功：新增 ${created} 位、更新 ${updated} 位。`
    messageType.value = response.conflicts ? 'error' : 'success'
  } catch (error) {
    message.value = readableApiError(error, 'CSV 驗證失敗，請檢查欄位。')
    messageType.value = 'error'
  } finally {
    previewing.value = false
  }
}

async function confirmImport(): Promise<void> {
  if (!preview.value.length) return
  importing.value = true
  try {
    const response = await $fetch<{
      count: number
      created: number
      updated: number
      unchanged: number
    }>('/api/import/attendees', {
      method: 'POST',
      body: { csv: csvText.value }
    })
    message.value = `匯入完成：新增 ${response.created}、更新 ${response.updated}、未變更 ${response.unchanged}。`
    messageType.value = 'success'
    preview.value = []
  } catch (error) {
    message.value = readableApiError(error, '匯入失敗，請重試。')
    messageType.value = 'error'
  } finally {
    importing.value = false
  }
}
</script>

<template>
  <section class="import-panel">
    <header class="topbar">
      <div>
        <p class="eyebrow">管理員功能</p>
        <h1>匯入報名名單</h1>
      </div>
    </header>

    <div class="file-card">
      <label for="attendee-csv">選擇 Excel 另存的 CSV 檔案</label>
      <input
        id="attendee-csv"
        type="file"
        accept=".csv,text/csv"
        @change="selectFile"
      />
      <p>
        必要欄位：name、company_name、mobile；可選欄位：email、registration_code。
      </p>
      <p v-if="fileName" class="file-name">已選擇：{{ fileName }}</p>
      <button
        type="button"
        :disabled="previewing || !csvText.trim()"
        @click="previewImport"
      >
        {{ previewing ? '驗證中' : '驗證並預覽' }}
      </button>
    </div>

    <p v-if="message" class="import-message" :class="messageType" role="status">
      {{ message }}
    </p>

    <section v-if="preview.length" class="preview-section">
      <div class="preview-heading">
        <h2>匯入預覽</h2>
        <span>{{ preview.length }} 位</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>姓名</th>
              <th>公司</th>
              <th>手機</th>
              <th>Email</th>
              <th>處理方式</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(record, index) in preview"
              :key="`${record.record.mobile}-${index}`"
            >
              <td>{{ record.record.name }}</td>
              <td>{{ record.record.companyName }}</td>
              <td>{{ record.record.mobile }}</td>
              <td>{{ record.record.email || '—' }}</td>
              <td>
                {{
                  record.action === 'create'
                    ? '新增'
                    : record.action === 'update'
                      ? '更新'
                      : record.action === 'unchanged'
                        ? '未變更'
                        : record.message
                }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <button
        type="button"
        class="confirm-button"
        :disabled="
          importing || preview.some((record) => record.action === 'conflict')
        "
        @click="confirmImport"
      >
        {{ importing ? '匯入中' : `確認匯入 ${preview.length} 位` }}
      </button>
    </section>
  </section>
</template>

<style scoped>
.import-panel {
  min-height: 70vh;
}

.staff-settings {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-bottom: 14px;
}

.staff-settings label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: #69738a;
  font-size: 13px;
  font-weight: 700;
}

.staff-settings input,
.staff-settings select {
  min-height: 44px;
  padding: 10px 12px;
  border: 1px solid #ccd3df;
  border-radius: 10px;
  color: #172033;
  background: #fff;
  font: inherit;
}

.file-card {
  padding: 16px;
  border: 1px dashed #9ba8bb;
  border-radius: 14px;
  background: #fff;
}

.file-card label {
  display: block;
  margin-bottom: 10px;
  font-weight: 800;
}

.file-card input {
  width: 100%;
  min-height: 44px;
}

.file-card p {
  margin: 8px 0;
  color: #69738a;
  font-size: 13px;
}

.file-name {
  font-weight: 700;
}

.file-card button,
.confirm-button {
  width: 100%;
  min-height: 46px;
  margin-top: 8px;
  border: 0;
  border-radius: 10px;
  color: #fff;
  background: #1f6f4a;
  font-weight: 800;
}

button:disabled {
  opacity: 0.55;
}

.import-message {
  margin: 14px 0 0;
  padding: 14px;
  border-radius: 12px;
  font-weight: 800;
}

.import-message.success {
  color: #155d3b;
  background: #daf4e5;
}

.import-message.error {
  color: #8f1d2c;
  background: #ffe2e5;
}

.preview-section {
  margin-top: 18px;
}

.preview-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.preview-heading h2 {
  margin: 0;
  font-size: 20px;
}

.preview-heading span {
  color: #69738a;
  font-size: 13px;
}

.table-wrap {
  overflow-x: auto;
  margin-top: 10px;
  border: 1px solid #e2e6ed;
  border-radius: 12px;
  background: #fff;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

th,
td {
  padding: 10px;
  border-bottom: 1px solid #e8edf3;
  text-align: left;
  white-space: nowrap;
}

th {
  color: #69738a;
  background: #f7f9fc;
}

tbody tr:last-child td {
  border-bottom: 0;
}

@media (max-width: 420px) {
  .staff-settings {
    grid-template-columns: 1fr;
  }
}
</style>

<script setup lang="ts">
import { onBeforeUnmount } from 'vue'
import AgendaView from '~/components/AgendaView.vue'
import AttendeeDirectoryView from '~/components/AttendeeDirectoryView.vue'
import CheckinView from '~/components/CheckinView.vue'
import ImportView from '~/components/ImportView.vue'
import LoginView from '~/components/LoginView.vue'
import UpdatesView from '~/components/UpdatesView.vue'
import { useAgenda } from '~/composables/useAgenda'
import { useStaffAuth } from '~/composables/useStaffAuth'

type ViewMode = 'agenda' | 'checkin' | 'updates' | 'import' | 'directory'
const VIEW_MODE_STORAGE_KEY = 'conference-checkin-view-mode-v1'
const viewModes: ViewMode[] = [
  'agenda',
  'checkin',
  'updates',
  'import',
  'directory'
]

const viewMode = ref<ViewMode>('agenda')
const agenda = useAgenda()
const auth = useStaffAuth()
const canViewDirectory = computed(() => auth.staff.value?.role === 'admin')
const canImportAttendees = computed(() => auth.staff.value?.role === 'admin')

watch(canViewDirectory, (value) => {
  if (!value && viewMode.value === 'directory') {
    viewMode.value = 'agenda'
  }
})

watch(canImportAttendees, (value) => {
  if (!value && viewMode.value === 'import') {
    viewMode.value = 'agenda'
  }
})

onMounted(async () => {
  const savedViewMode = localStorage.getItem(VIEW_MODE_STORAGE_KEY)
  if (savedViewMode && viewModes.includes(savedViewMode as ViewMode)) {
    viewMode.value = savedViewMode as ViewMode
  }
  await Promise.all([agenda.start(), auth.refresh()])
})
onBeforeUnmount(agenda.stop)

watch(viewMode, (value) => {
  localStorage.setItem(VIEW_MODE_STORAGE_KEY, value)
})
</script>

<template>
  <main class="app-shell">
    <NuxtRouteAnnouncer />

    <nav class="view-switcher" aria-label="主要功能">
      <button
        type="button"
        :class="{ active: viewMode === 'agenda' }"
        @click="viewMode = 'agenda'"
      >
        議程
      </button>
      <button
        type="button"
        :class="{ active: viewMode === 'checkin' }"
        @click="viewMode = 'checkin'"
      >
        櫃台報到
      </button>
      <button
        type="button"
        :class="{ active: viewMode === 'updates' }"
        @click="viewMode = 'updates'"
      >
        發布異動
      </button>
      <button
        v-if="canImportAttendees"
        type="button"
        :class="{ active: viewMode === 'import' }"
        @click="viewMode = 'import'"
      >
        匯入名單
      </button>
      <button
        v-if="canViewDirectory"
        type="button"
        :class="{ active: viewMode === 'directory' }"
        @click="viewMode = 'directory'"
      >
        名單查閱
      </button>
    </nav>

    <div v-if="auth.staff.value" class="signed-in">
      <span>{{ auth.staff.value.name }}</span>
      <button type="button" @click="auth.logout">登出</button>
    </div>

    <CheckinView
      v-if="viewMode === 'checkin' && auth.staff.value"
      :counter-id="auth.staff.value.counterId"
    />
    <ImportView v-else-if="viewMode === 'import' && canImportAttendees" />
    <AttendeeDirectoryView
      v-else-if="viewMode === 'directory' && canViewDirectory"
    />
    <UpdatesView
      v-else-if="viewMode === 'updates' && auth.staff.value"
      :sessions="agenda.sessions.value"
      :venues="agenda.venues.value"
      @published="agenda.applySessionUpdate"
      @occupancy-updated="agenda.applyVenueUpdate"
    />
    <LoginView
      v-else-if="viewMode !== 'agenda' && !auth.loading.value"
      :login="auth.login"
    />
    <AgendaView
      v-else
      :sessions="agenda.sessions.value"
      :venues="agenda.venues.value"
      :loading="agenda.loading.value"
      :using-cache="agenda.usingCache.value"
      :synced-at="agenda.syncedAt.value"
      :error-message="agenda.errorMessage.value"
      :sync-status="agenda.syncStatus.value"
      :latest-update="agenda.latestUpdate.value"
      @refresh="agenda.loadAgenda"
    />
  </main>
</template>

<style>
:root {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  color: #172033;
  background: #f4f6fa;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-width: 320px;
  background: #f4f6fa;
}

button,
input,
select,
textarea {
  font: inherit;
}

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.eyebrow {
  margin: 0 0 2px;
  color: #69738a;
  font-size: 13px;
  font-weight: 700;
}

h1 {
  margin: 0;
  font-size: 28px;
  line-height: 1.15;
}
</style>

<style scoped>
.app-shell {
  width: min(100%, 680px);
  min-height: 100vh;
  margin: 0 auto;
  padding: 20px 16px 40px;
}

.view-switcher {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
  gap: 6px;
  margin-bottom: 18px;
  padding: 4px;
  border-radius: 14px;
  background: #e8edf5;
}

.view-switcher button {
  min-height: 44px;
  border: 0;
  border-radius: 10px;
  color: #69738a;
  background: transparent;
  font-weight: 800;
}

.view-switcher button.active {
  color: #172033;
  background: #fff;
  box-shadow: 0 2px 8px rgb(31 48 80 / 8%);
}

.signed-in {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  margin: -6px 0 14px;
  color: #69738a;
  font-size: 13px;
}

.signed-in button {
  min-height: 36px;
  padding: 7px 10px;
  border: 1px solid #ccd3df;
  border-radius: 9px;
  color: #24324a;
  background: #fff;
  font-weight: 700;
}

@media (max-width: 420px) {
  .app-shell {
    padding-inline: 12px;
  }
}
</style>

<script setup lang="ts">
import AgendaView from '~/components/AgendaView.vue'
import CheckinView from '~/components/CheckinView.vue'
import ImportView from '~/components/ImportView.vue'
import UpdatesView from '~/components/UpdatesView.vue'
import { useAgenda } from '~/composables/useAgenda'

type ViewMode = 'agenda' | 'checkin' | 'updates' | 'import'

const viewMode = ref<ViewMode>('agenda')
const agenda = useAgenda()

onMounted(agenda.start)
onBeforeUnmount(agenda.stop)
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
        type="button"
        :class="{ active: viewMode === 'import' }"
        @click="viewMode = 'import'"
      >
        匯入名單
      </button>
    </nav>

    <CheckinView v-if="viewMode === 'checkin'" />
    <ImportView v-else-if="viewMode === 'import'" />
    <UpdatesView
      v-else-if="viewMode === 'updates'"
      :sessions="agenda.sessions.value"
      :venues="agenda.venues.value"
      @published="agenda.applySessionUpdate"
    />
    <AgendaView
      v-else
      :sessions="agenda.sessions.value"
      :venues="agenda.venues.value"
      :loading="agenda.loading.value"
      :using-cache="agenda.usingCache.value"
      :synced-at="agenda.syncedAt.value"
      :error-message="agenda.errorMessage.value"
      :stream-status="agenda.streamStatus.value"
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
  grid-template-columns: repeat(4, 1fr);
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

@media (max-width: 420px) {
  .app-shell {
    padding-inline: 12px;
  }
}
</style>

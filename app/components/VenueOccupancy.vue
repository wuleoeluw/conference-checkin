<script setup lang="ts">
import type { Venue } from '~/types/conference'

defineProps<{ venues: Venue[] }>()

function statusLabel(status: Venue['status']): string {
  return {
    available: '尚有空位',
    near_full: '接近滿場',
    full: '已滿場'
  }[status]
}

function occupancyPercent(venue: Venue): number {
  if (venue.capacity <= 0) return 0
  return Math.min(100, Math.round((venue.occupied / venue.capacity) * 100))
}
</script>

<template>
  <section class="occupancy-section" aria-labelledby="occupancy-title">
    <div class="section-heading">
      <p class="eyebrow">即時入場參考</p>
      <h2 id="occupancy-title">各廳即時人數</h2>
    </div>
    <div class="venue-grid">
      <article
        v-for="venue in venues"
        :key="venue.id"
        class="venue-card"
        :class="venue.status"
      >
        <div class="venue-title-row">
          <h3>{{ venue.name }}</h3>
          <span class="occupancy-badge">{{ statusLabel(venue.status) }}</span>
        </div>
        <p class="venue-count">
          <strong>{{ venue.occupied }}</strong> / {{ venue.capacity }} 人
        </p>
        <div
          class="occupancy-track"
          role="progressbar"
          :aria-label="`${venue.name}使用率`"
          :aria-valuenow="occupancyPercent(venue)"
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <span
            class="occupancy-fill"
            :style="{ width: `${occupancyPercent(venue)}%` }"
          ></span>
        </div>
        <p class="remaining">
          {{
            venue.capacity <= venue.occupied
              ? '請改選其他場次'
              : `約剩 ${venue.capacity - venue.occupied} 個位置`
          }}
        </p>
      </article>
    </div>
  </section>
</template>

<style scoped>
.occupancy-section {
  margin-bottom: 22px;
}

.section-heading h2 {
  margin: 0;
  font-size: 20px;
}

.venue-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 10px;
}

.venue-card {
  padding: 13px;
  border: 1px solid #e2e6ed;
  border-radius: 14px;
  background: #fff;
}

.venue-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.venue-title-row h3 {
  margin: 0;
  font-size: 16px;
}

.occupancy-badge {
  flex: none;
  padding: 3px 7px;
  border-radius: 999px;
  color: #155d3b;
  background: #daf4e5;
  font-size: 11px;
  font-weight: 800;
}

.near_full .occupancy-badge {
  color: #805400;
  background: #fff1c7;
}

.full .occupancy-badge {
  color: #8f1d2c;
  background: #ffe2e5;
}

.venue-count {
  margin: 12px 0 8px;
  color: #69738a;
  font-size: 13px;
}

.venue-count strong {
  color: #172033;
  font-size: 20px;
}

.occupancy-track {
  overflow: hidden;
  height: 8px;
  border-radius: 999px;
  background: #e8edf5;
}

.occupancy-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: #2c9466;
}

.near_full .occupancy-fill {
  background: #d48b15;
}

.full .occupancy-fill {
  background: #d45454;
}

.remaining {
  margin: 7px 0 0;
  color: #69738a;
  font-size: 12px;
}

@media (max-width: 420px) {
  .venue-grid {
    grid-template-columns: 1fr;
  }
}
</style>

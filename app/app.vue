<template>
  <main>
    <NuxtRouteAnnouncer />
    <h1>conference-checkin</h1>
    <p>Nuxt + Nitro API skeleton is ready.</p>
    <ul>
      <li><a href="/api/sessions" target="_blank">GET /api/sessions</a></li>
      <li>
        <a href="/api/venues/occupancy" target="_blank"
          >GET /api/venues/occupancy</a
        >
      </li>
      <li>
        <a href="/api/session-updates?since=0" target="_blank"
          >GET /api/session-updates?since=0</a
        >
      </li>
    </ul>
  </main>
</template>

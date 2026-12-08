<script setup lang="ts">
async function login(user: string | null) {
  await $fetch('/api/login', { method: 'POST', body: { user } })
  await refreshPermix()
}
</script>

<template>
  <nav>
    <NuxtLink to="/">Home</NuxtLink> · <NuxtLink to="/admin">Admin</NuxtLink> ·
    <NuxtLink to="/beta">Beta</NuxtLink> ·
    <NuxtLink to="/cached">Cached (swr)</NuxtLink> ·
    <NuxtLink to="/static">Static (prerender)</NuxtLink>
  </nav>
  <p>
    Log in as
    <button data-test="login-alice" @click="login('alice')">
      Alice (admin)
    </button>
    <button data-test="login-bob" @click="login('bob')">Bob (user)</button>
    <button data-test="logout" @click="login(null)">Guest</button>
  </p>
  <NuxtPage />
</template>

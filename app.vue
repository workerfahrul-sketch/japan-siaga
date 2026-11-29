<script setup lang="ts">
const route = useRoute()
</script>

<template>
  <div>
    <AppNav v-if="route.path !== '/pantauan'" />
    <NuxtPage />
  </div>
</template>

<script setup lang="ts">
import { Menu, X, Box, BookOpen, Activity } from 'lucide-vue-next'

const route = useRoute()
const { $lenis } = useNuxtApp()
const pendingHash = useState<string>('pendingHash', () => '')
const open = ref(false)

// Tutup menu HP setiap pindah halaman.
watch(() => route.fullPath, () => (open.value = false))

// Link ke bagian di landing. Dari halaman lain: pindah dulu ke "/", lalu LongsorScene yang menggulir.
async function jump(hash: string) {
  open.value = false
  if (route.path !== '/') {
    pendingHash.value = hash
    await navigateTo('/')
    return
  }
  const el = document.querySelector(hash)
  if (!el) return
  if ($lenis) $lenis.scrollTo(el as HTMLElement, { duration: 1.6 })
  else el.scrollIntoView({ behavior: 'smooth' })
}
</script>

<template>
  <header class="nav" :class="{ 'nav--open': open }">
    <div class="nav__in">
      <NuxtLink to="/" class="nav__logo" aria-label="GeoSiaga, beranda">
        <img class="brand-img" src="/favicon.svg" alt="" width="32" height="32" />
        <span>GeoSiaga</span>
      </NuxtLink>

      <button class="nav__toggle" type="button" :aria-expanded="open" aria-controls="nav-links" aria-label="Buka menu" @click="open = !open">
        <X v-if="open" class="ic" :size="22" />
        <Menu v-else class="ic" :size="22" />
      </button>

      <div id="nav-links" class="nav__panel">
        <nav class="nav__pill" aria-label="Navigasi utama">
          <a class="nav__link" href="/#simulasi" @click.prevent="jump('#simulasi')"><Box class="ic" :size="16" />Simulasi</a>
          <a class="nav__link" href="/#edukasi" @click.prevent="jump('#edukasi')"><BookOpen class="ic" :size="16" />Edukasi</a>
        </nav>
        <NuxtLink to="/pantauan" class="btn btn--sm nav__cta" :aria-current="route.path === '/pantauan' ? 'page' : undefined"><Activity class="ic" :size="16" />Pantauan Lereng</NuxtLink>
      </div>
    </div>
  </header>
</template>

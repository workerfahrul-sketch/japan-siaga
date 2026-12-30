<script setup lang="ts">
import { Phone, Send } from 'lucide-vue-next'

const config = useRuntimeConfig()
const tel = (v: string) => `tel:${v.replace(/[^\d+]/g, '')}`
const contacts = computed(() => [
  { label: 'BPBD Kabupaten Kudus', value: config.public.contactBpbd as string },
  { label: 'Ketua Karang Taruna', value: config.public.contactKarangTaruna as string },
  { label: 'Posko Desa Japan', value: config.public.contactPosko as string },
])
</script>

<template>
  <footer class="sf" id="kontak">
    <div class="sf__in">
      <div>
        <p class="sf__brand"><img class="brand-img" src="/favicon.svg" alt="" width="32" height="32" />Japan Tangguh Bencana</p>
        <div class="sf__list">
          <p v-for="c in contacts" :key="c.label" class="sf__item">
            <span class="sf__name"><Phone class="ic" :size="18" aria-hidden="true" />{{ c.label }}</span>
            <a v-if="c.value" :href="tel(c.value)">{{ c.value }}</a>
            <span v-else class="sf__muted">Nomor belum diisi</span>
          </p>
        </div>
      </div>
      <a v-if="config.public.telegramUrl" class="btn" :href="config.public.telegramUrl as string" target="_blank" rel="noopener"><Send class="ic" :size="18" />Gabung Telegram</a>
    </div>
    <p class="sf__credit">Sumber data: BMKG (gempa), Open-Meteo (cuaca, hanya mode demo). Kontak dan koordinasi: BPBD Kudus · Destana Japan · Tangguh Bencana.</p>
  </footer>
</template>

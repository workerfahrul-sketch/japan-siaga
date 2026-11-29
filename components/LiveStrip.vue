<script setup lang="ts">
import { CloudRain, Droplets, MoveDiagonal, ArrowRight, TriangleAlert } from 'lucide-vue-next'
import type { Level, MonitoringResponse } from '~/types/monitoring'

const props = defineProps<{
  monitoring: MonitoringResponse | null | undefined
  error: unknown
}>()

const LABEL: Record<Level, string> = { normal: 'NORMAL', waspada: 'WASPADA', siaga: 'SIAGA', bahaya: 'BAHAYA' }
const lvl = computed<Level>(() => props.monitoring?.status.landslide.level ?? 'normal')
const fmt = (n: number, dp = 0) => n.toLocaleString('id-ID', { minimumFractionDigits: dp, maximumFractionDigits: dp })
</script>

<template>
  <section class="ls" aria-labelledby="ls-h">
    <div class="ls__in">
      <div class="ls__head">
        <h2 id="ls-h">Status lereng Desa Japan</h2>
        <span v-if="props.monitoring?.mode === 'demo'" class="ls__demo">Mode demo</span>
      </div>

      <p v-if="!props.monitoring && !props.error" class="ls__muted">Memuat data…</p>
      <p v-else-if="!props.monitoring" class="ls__none" role="alert"><TriangleAlert class="ic" :size="20" style="vertical-align: -4px; margin-right: 8px" />Tidak ada data. Jangan anggap lereng aman, hubungi posko desa atau BPBD.</p>

      <div v-else class="ls__row">
        <div class="ls__status" :class="`lv-${lvl}`" role="status">
          <span>Status</span>
          <b>{{ LABEL[lvl] }}</b>
        </div>
        <dl class="ls__vals">
          <div v-reveal="0" class="card ls__val"><dt><CloudRain class="ic" :size="18" />Curah hujan</dt><dd>{{ fmt(props.monitoring.sensors.rainfallMmPerH, 1) }} <small>mm/jam</small></dd></div>
          <div v-reveal="1" class="card ls__val"><dt><Droplets class="ic" :size="18" />Kelembapan tanah</dt><dd>{{ fmt(props.monitoring.sensors.soilMoisturePct) }} <small>%</small></dd></div>
          <div v-reveal="2" class="card ls__val"><dt><MoveDiagonal class="ic" :size="18" />Kemiringan</dt><dd>{{ fmt(props.monitoring.sensors.tiltDeg, 1) }} <small>°</small></dd></div>
        </dl>
        <NuxtLink to="/pantauan" class="btn ls__btn">Buka dashboard lengkap<ArrowRight class="ic" :size="18" /></NuxtLink>
      </div>

      <p v-if="props.monitoring && props.error" class="ls__muted ls__src" role="status">
        Gagal memperbarui data. Nilai yang ditampilkan mungkin sudah lama.
      </p>
      <p v-if="props.monitoring?.mode === 'demo'" class="ls__muted ls__src">
        Mode demo: cuaca dari Open-Meteo (estimasi area), kemiringan dan getaran masih simulasi. Bukan pembacaan alat di lereng.
      </p>
    </div>
  </section>
</template>

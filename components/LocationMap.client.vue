<script setup lang="ts">
import type { Earthquake, Level } from '~/types/monitoring'

const props = defineProps<{
  station: { name: string; lat: number; lng: number }
  weatherPoint: { lat: number; lng: number; elevationM: number | null } | null
  quake: Earthquake | null
  level: Level
}>()

const el = ref<HTMLElement | null>(null)
const view = ref<'station' | 'quake'>('station')
const hasQuake = computed(() => props.quake?.lat != null && props.quake?.lng != null)

const COLORS: Record<Level, string> = { normal: '#b9f35a', waspada: '#f2b705', siaga: '#e8630a', bahaya: '#c1121f' }
let L: any
let map: any
let layer: any

function draw() {
  if (!map) return
  layer.clearLayers()
  const s = props.station
  const w = props.weatherPoint

  if (w) {
    L.polyline([[s.lat, s.lng], [w.lat, w.lng]], { color: '#4a4a4a', weight: 1, dashArray: '4 4' }).addTo(layer)
    L.circleMarker([w.lat, w.lng], { radius: 6, color: '#111', weight: 2, fillColor: '#fff', fillOpacity: 1 })
      .bindTooltip('Titik data cuaca (Open-Meteo)')
      .addTo(layer)
  }
  if (hasQuake.value) {
    const q = props.quake!
    L.marker([q.lat, q.lng], { icon: L.divIcon({ className: 'quake-pin', html: '<span></span>', iconSize: [16, 16] }) })
      .bindTooltip(`Gempa M ${q.magnitude.toFixed(1)}: ${q.region}`)
      .addTo(layer)
  }
  // titik pemantauan paling atas, warnanya mengikuti level status
  L.circleMarker([s.lat, s.lng], { radius: 11, color: '#fff', weight: 3, fillColor: COLORS[props.level], fillOpacity: 1 })
    .bindTooltip(`Titik pemantauan: ${s.name}`)
    .addTo(layer)
}

function fit() {
  if (!map) return
  const s = props.station
  if (view.value === 'quake' && hasQuake.value) {
    map.fitBounds([[s.lat, s.lng], [props.quake!.lat, props.quake!.lng]], { padding: [48, 48] })
  } else {
    map.setView([s.lat, s.lng], 12)
  }
}

onMounted(async () => {
  const mod: any = await import('leaflet')
  await import('leaflet/dist/leaflet.css')
  L = mod.default ?? mod
  map = L.map(el.value!, { scrollWheelZoom: false }).setView([props.station.lat, props.station.lng], 12)
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map)
  layer = L.layerGroup().addTo(map)
  draw()
  fit()
})

onBeforeUnmount(() => map?.remove())

watch(() => [props.station.lat, props.station.lng, props.level, props.quake?.time, props.weatherPoint?.lat, props.weatherPoint?.lng], draw)
watch(view, fit)
</script>

<template>
  <div>
    <div class="map__bar" role="group" aria-label="Tampilan peta">
      <button class="btn btn--sm" :class="{ 'btn--on': view === 'station' }" :aria-pressed="view === 'station'" @click="view = 'station'">
        Titik pemantauan
      </button>
      <button v-if="hasQuake" class="btn btn--sm" :class="{ 'btn--on': view === 'quake' }" :aria-pressed="view === 'quake'" @click="view = 'quake'">
        Lokasi gempa terakhir
      </button>
    </div>
    <div ref="el" class="map" role="img" aria-label="Peta lokasi titik pemantauan, titik data cuaca, dan pusat gempa"></div>
    <ul class="map__legend">
      <li><span class="dot dot--station" :style="{ background: COLORS[level] }"></span>Titik pemantauan (warna mengikuti status)</li>
      <li v-if="weatherPoint"><span class="dot dot--weather"></span>Titik data cuaca</li>
      <li v-if="hasQuake"><span class="dot dot--quake"></span>Pusat gempa terakhir</li>
    </ul>
  </div>
</template>

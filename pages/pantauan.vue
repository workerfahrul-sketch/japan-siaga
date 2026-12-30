<script setup lang="ts">
import {
  CloudRain, Droplets, MoveDiagonal, Vibrate, Thermometer, MapPin, Activity, Cpu, Sun, Wifi, BatteryMedium,
  ShieldCheck, Eye, TriangleAlert, Siren, Split, TreePine, Volume2, Phone, Send, Info, WifiOff, SlidersHorizontal, BookOpen, Gauge,
  LayoutDashboard, Box, Menu, X, Waves, ListChecks,
} from 'lucide-vue-next'
import type { Level, MonitoringResponse, Scenario } from '~/types/monitoring'

const title = 'Pantauan Lereng Real-time · GeoSiaga EWS Desa Japan Kudus'
const description = 'Dashboard status lereng Desa Japan, Kudus: curah hujan, kelembapan tanah, kemiringan, getaran, dan gempa terakhir dari BMKG.'
const siteUrl = (useRuntimeConfig().public.siteUrl as string) || 'https://geosiaga.example'
useSeoMeta({
  title, description,
  ogTitle: title, ogDescription: description, ogType: 'website', ogLocale: 'id_ID', ogUrl: `${siteUrl}/pantauan`, ogImage: `${siteUrl}/og-image.png`,
  twitterCard: 'summary_large_image', twitterTitle: title, twitterDescription: description, twitterImage: `${siteUrl}/og-image.png`,
})
useHead({ link: [{ rel: 'canonical', href: `${siteUrl}/pantauan` }] })

const config = useRuntimeConfig()
const { data, error, refresh } = await useFetch<MonitoringResponse>('/api/monitoring', { server: false, lazy: true })

// ---- waktu & penyegaran otomatis ----
const now = ref(Date.now())
let pollTimer: ReturnType<typeof setInterval> | undefined
let clockTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  pollTimer = setInterval(() => refresh(), 30_000)
  clockTimer = setInterval(() => (now.value = Date.now()), 15_000)
})
onBeforeUnmount(() => {
  clearInterval(pollTimer)
  clearInterval(clockTimer)
})

function ago(min: number) {
  if (min < 1) return 'baru saja'
  if (min < 60) return `${min} menit lalu`
  const h = Math.floor(min / 60)
  return h < 24 ? `${h} jam lalu` : `${Math.floor(h / 24)} hari lalu`
}
const ageMin = computed(() => (data.value ? Math.max(0, Math.floor((now.value - Date.parse(data.value.timestamp)) / 60_000)) : null))
// Mode demo: data cuaca Open-Meteo diperbarui tiap ~15 menit, jadi batas terlambat lebih longgar.
const staleAfterMin = computed(() => (data.value?.mode === 'demo' ? 45 : 5))
const stale = computed(() => !!error.value || (ageMin.value ?? 0) > staleAfterMin.value)
const updatedText = computed(() => {
  if (ageMin.value == null) return ''
  return data.value?.mode === 'demo' ? `Data cuaca diamati ${ago(ageMin.value)}` : `Diperbarui ${ago(ageMin.value)}`
})
const badge = computed(() => {
  if (!data.value) return { text: error.value ? 'TIDAK ADA DATA' : 'MEMUAT', cls: 'badge--danger' }
  if (stale.value) return { text: 'TERLAMBAT', cls: 'badge--danger' }
  return data.value.mode === 'demo' ? { text: 'DATA', cls: '' } : { text: 'LANGSUNG', cls: 'badge--live' }
})

// ---- teks per level ----
const LEVELS: Level[] = ['normal', 'waspada', 'siaga', 'bahaya']
const INFO: Record<Level, { label: string; sentence: string; todo: string[]; legend: string }> = {
  normal: { label: 'NORMAL', legend: 'Aman.', sentence: 'Lereng aman. Tidak ada tanda pergerakan tanah.', todo: ['Beraktivitas seperti biasa. Tetap pantau saat hujan deras.'] },
  waspada: { label: 'WASPADA', legend: 'Hujan lebat, tetap pantau.', sentence: 'Hujan atau kelembapan tanah mulai tinggi.', todo: ['Tetap pantau status ini setiap beberapa jam.', 'Siapkan tas darurat berisi dokumen dan obat.'] },
  siaga: { label: 'SIAGA', legend: 'Tanah jenuh, siap-siap.', sentence: 'Tanah sudah jenuh. Lereng perlu diwaspadai.', todo: ['Siap-siap meninggalkan rumah bila status naik.', 'Jauhi tepi lereng dan aliran sungai.'] },
  bahaya: { label: 'BAHAYA', legend: 'Segera evakuasi ke titik kumpul.', sentence: 'Ada tanda pergerakan tanah.', todo: ['Keluar rumah dengan tenang.', 'Bawa dokumen dan obat penting.', 'Menuju titik kumpul.'] },
}
const lvl = computed<Level>(() => data.value?.status.landslide.level ?? 'normal')
const LEVEL_ICON = { normal: ShieldCheck, waspada: Eye, siaga: TriangleAlert, bahaya: Siren } as const

// ---- kartu sensor ----
const fmt = (n: number, dp = 0) => n.toLocaleString('id-ID', { minimumFractionDigits: dp, maximumFractionDigits: dp })
const SRC: Record<string, string> = { 'open-meteo': 'Open-Meteo', simulasi: 'Simulasi', alat: 'Alat' }
const WORDS = {
  rain: { waspada: 'Hujan lebat', siaga: 'Sangat lebat', bahaya: 'Ekstrem' },
  soil: { normal: 'Normal', waspada: 'Lembap', siaga: 'Jenuh', bahaya: 'Sangat jenuh' },
  tilt: { normal: 'Stabil', waspada: 'Perlu dipantau', siaga: 'Bergeser', bahaya: 'Bergeser besar' },
  vib: { normal: 'Aman', waspada: 'Lemah', siaga: 'Terasa', bahaya: 'Kuat' },
} as const

const cards = computed(() => {
  const d = data.value
  if (!d) return []
  const st = d.status.sensors
  const s = d.sensors
  const rainWord = st.rain === 'normal' ? (s.rainfallMmPerH < 0.1 ? 'Tidak hujan' : 'Hujan ringan') : WORDS.rain[st.rain]
  const vibValue = s.vibration < 0.05 ? 'Tidak ada' : s.vibration < 0.15 ? 'Lemah' : 'Kuat'
  return [
    { id: 'rain', icon: CloudRain, label: 'Curah hujan', value: fmt(s.rainfallMmPerH, 1), unit: 'mm/jam', level: st.rain, word: rainWord, src: d.sources.rainfallMmPerH },
    { id: 'soil', icon: Droplets, label: 'Kelembapan tanah', value: fmt(s.soilMoisturePct), unit: '%', level: st.soil, word: WORDS.soil[st.soil], src: d.sources.soilMoisturePct },
    { id: 'tilt', icon: MoveDiagonal, label: 'Kemiringan tanah', value: fmt(s.tiltDeg, 1), unit: '°', level: st.tilt, word: WORDS.tilt[st.tilt], src: d.sources.tiltDeg },
    { id: 'vib', icon: Vibrate, label: 'Getaran tanah', value: vibValue, unit: '', level: st.vibration, word: WORDS.vib[st.vibration], src: d.sources.vibration },
    { id: 'air', icon: Thermometer, label: 'Suhu udara', value: fmt(s.airTempC), unit: '°C', level: 'normal' as Level, word: `Lembap ${fmt(s.airHumidityPct)}%`, src: d.sources.airTempC },
  ]
})

// ---- lokasi ----
const coord = (lat: number, lng: number) => `${fmt(lat, 4)}, ${fmt(lng, 4)}`

// ---- gempa ----
const quake = computed(() => data.value?.earthquake ?? null)
const quakeAgo = computed(() => (quake.value ? ago(Math.max(0, Math.floor((now.value - Date.parse(quake.value.time)) / 60_000))) : ''))

// ---- kondisi alat ----
const deviceRows = computed(() => {
  const dv = data.value?.device
  if (!dv) return []
  return [
    { label: 'Listrik surya', icon: Sun, word: dv.solar === 'baik' ? 'Baik' : 'Bermasalah', level: (dv.solar === 'baik' ? 'normal' : 'bahaya') as Level },
    { label: 'Sinyal telemetri', icon: Wifi, word: dv.signal === 'terhubung' ? 'Terhubung' : 'Terputus', level: (dv.signal === 'terhubung' ? 'normal' : 'bahaya') as Level },
    { label: 'Baterai cadangan', icon: BatteryMedium, word: dv.batteryPct >= 40 ? `Cukup (${dv.batteryPct}%)` : `Rendah (${dv.batteryPct}%)`, level: (dv.batteryPct >= 40 ? 'normal' : 'siaga') as Level },
  ]
})

// ---- kontak ----
const tel = (v: string) => `tel:${v.replace(/[^\d+]/g, '')}`
const contacts = computed(() => [
  { label: 'BPBD Kabupaten Kudus', value: config.public.contactBpbd as string },
  { label: 'Ketua Karang Taruna', value: config.public.contactKarangTaruna as string },
  { label: 'Posko Desa Japan', value: config.public.contactPosko as string },
])

// ---- panel simulasi (hanya mode demo) ----
const sim = reactive<{ scenario: Scenario; quake: boolean }>({ scenario: 'auto', quake: false })
watch(
  () => data.value?.mode,
  async (m) => {
    if (m !== 'demo') return
    try {
      Object.assign(sim, await $fetch('/api/simulasi'))
    } catch {}
  },
  { immediate: true },
)
async function setSim(patch: Partial<typeof sim>) {
  Object.assign(sim, patch)
  await $fetch('/api/simulasi', { method: 'POST', body: { scenario: sim.scenario, quake: sim.quake } })
  await refresh()
}
const SCENARIOS: { id: Scenario; label: string }[] = [
  { id: 'auto', label: 'Otomatis' },
  { id: 'normal', label: 'Normal' },
  { id: 'waspada', label: 'Waspada' },
  { id: 'siaga', label: 'Siaga' },
  { id: 'bahaya', label: 'Bahaya' },
]

const SIGNS = [
  { i: Split, t: 'Muncul retakan baru di tanah atau dinding rumah.' },
  { i: TreePine, t: 'Pohon, tiang, atau pagar mulai miring.' },
  { i: Droplets, t: 'Mata air atau sungai tiba-tiba keruh atau berhenti mengalir.' },
  { i: Volume2, t: 'Terdengar suara gemuruh dari arah lereng.' },
]

// ---- kerangka dashboard: sidebar, menu HP, scroll-spy ----
const { $lenis } = useNuxtApp()
const menuOpen = ref(false)
const active = ref('ringkasan')
const SIDE = [
  { id: 'ringkasan', t: 'Ringkasan', i: LayoutDashboard },
  { id: 'sensor', t: 'Sensor lereng', i: Activity },
  { id: 'peta', t: 'Peta lokasi', i: MapPin },
  { id: 'level', t: 'Tingkat bahaya', i: ShieldCheck },
  { id: 'tanda', t: 'Tanda longsor', i: BookOpen },
]
function go(id: string) {
  menuOpen.value = false
  active.value = id
  const el = document.getElementById(id)
  if (!el) return
  if ($lenis) $lenis.scrollTo(el, { offset: -72, duration: 1.4 })
  else el.scrollIntoView({ behavior: 'smooth' })
}
onMounted(() => {
  const io = new IntersectionObserver(
    (entries) => { for (const e of entries) if (e.isIntersecting) active.value = e.target.id },
    { rootMargin: '-30% 0px -60% 0px' },
  )
  SIDE.forEach((x) => { const el = document.getElementById(x.id); if (el) io.observe(el) })
  onBeforeUnmount(() => io.disconnect())
})

// ---- notifikasi di panel kanan ----
const notes = computed(() => {
  const out: { icon: any; text: string; time: string; level: Level }[] = []
  if (!data.value) {
    out.push({ icon: WifiOff, text: error.value ? 'Data alat belum bisa diterima. Jangan anggap lereng aman.' : 'Memuat data…', time: '', level: error.value ? 'bahaya' : 'normal' })
    return out
  }
  out.push({ icon: LEVEL_ICON[lvl.value], text: `Status lereng: ${INFO[lvl.value].label}`, time: updatedText.value, level: lvl.value })
  if (error.value) out.push({ icon: WifiOff, text: 'Gagal memperbarui data. Angka bisa sudah lama.', time: '', level: 'siaga' })
  if (data.value.mode === 'demo') for (const w of data.value.warnings) out.push({ icon: Info, text: w, time: '', level: 'waspada' })
  return out
})
const KPI = computed(() => cards.value.filter((c) => c.id !== 'air'))
const AIR = computed(() => cards.value.find((c) => c.id === 'air'))

</script>

<template>
  <div class="app" :class="{ 'app--open': menuOpen }">
    <div class="scrim" @click="menuOpen = false" />

    <!-- sidebar -->
    <aside class="side" data-lenis-prevent aria-label="Menu dashboard">
      <NuxtLink to="/" class="side__brand" aria-label="GeoSiaga, beranda"><img class="brand-img" src="/favicon.svg" alt="" width="30" height="30" />GeoSiaga</NuxtLink>
      <div class="side__group">
        <h2>Dashboard</h2>
        <button v-for="x in SIDE" :key="x.id" type="button" class="side__link" :class="{ 'is-active': active === x.id }" @click="go(x.id)">
          <component :is="x.i" class="ic" aria-hidden="true" />{{ x.t }}
        </button>
      </div>
      <div class="side__group">
        <h2>Halaman</h2>
        <NuxtLink to="/" class="side__link"><Box class="ic" aria-hidden="true" />Simulasi 3D</NuxtLink>
        <NuxtLink to="/#edukasi" class="side__link"><BookOpen class="ic" aria-hidden="true" />Edukasi</NuxtLink>
      </div>
      <a class="btn btn--ghost btn--sm side__telegram" :href="config.public.telegramUrl || 'https://t.me/+OcWM9AqhqvQ5YWE1'" target="_blank" rel="noopener noreferrer">
        <Send class="ic" :size="16" aria-hidden="true" />Gabung Telegram
      </a>
      <div class="side__foot" :class="`lv-${lvl}`">
        <span>Status sekarang</span>
        <b>{{ data ? INFO[lvl].label : '...' }}</b>
      </div>
    </aside>

    <div class="main">
      <header class="bar">
        <div class="bar__l">
          <button class="bar__menu" type="button" aria-label="Buka menu" @click="menuOpen = !menuOpen"><X v-if="menuOpen" class="ic" /><Menu v-else class="ic" /></button>
          <p class="crumb"><span>Dashboard</span><i>/</i><b>Pantauan lereng</b></p>
        </div>
        <div class="bar__r">
          <span>{{ updatedText }}</span>
          <span class="badge" :class="badge.cls">{{ badge.text }}</span>
        </div>
      </header>

      <main class="content">
        <div class="title" id="ringkasan">
          <div>
            <h1>Pantauan Longsor Desa Japan</h1>
            <p><MapPin class="ic" aria-hidden="true" />{{ data?.station.name ?? 'Lereng Dukuh Japan Lor, Desa Japan, Kec. Dawe, Kab. Kudus' }}</p>
          </div>
        </div>

        <p v-if="!data && !error" class="loading">Memuat data…</p>

        <section v-else-if="!data" class="status status--none" role="alert">
          <h2 class="status__word">TIDAK ADA DATA</h2>
          <p class="status__sentence">Data alat belum bisa diterima. Jangan anggap lereng aman. Hubungi posko desa atau BPBD Kabupaten Kudus.</p>
        </section>

        <template v-if="data">
          <!-- kartu sensor -->
          <section id="sensor" aria-label="Kondisi sensor">
            <div class="kpis">
              <article v-for="(c, i) in KPI" :key="c.id" v-reveal="i" class="card card--hover kpi">
                <div class="kpi__top"><span>{{ c.label }}</span><component :is="c.icon" class="ic" aria-hidden="true" /></div>
                <p class="kpi__val" :class="{ 'kpi__val--word': c.id === 'vib' }">{{ c.value }}<small v-if="c.unit">{{ c.unit }}</small></p>
                <div class="kpi__foot">
                  <span class="tag" :class="`tag--${c.level}`">{{ c.word }}</span>
                  <span v-if="data.mode === 'demo'">{{ SRC[c.src] }}</span>
                </div>
              </article>
            </div>
          </section>

          <!-- status + peta -->
          <div class="row">
            <section class="s5 col" aria-label="Status lereng">
              <div class="status" :class="`lv-${lvl}`" role="status" aria-live="polite">
                <span class="status__tag"><component :is="LEVEL_ICON[lvl]" class="ic" aria-hidden="true" />Status lereng</span>
                <h2 class="status__word">{{ INFO[lvl].label }}</h2>
                <p class="status__sentence">{{ INFO[lvl].sentence }}</p>
                <div class="status__todo">
                  <h3>Apa yang harus dilakukan</h3>
                  <ol v-if="lvl === 'bahaya'" class="status__list"><li v-for="t in INFO[lvl].todo" :key="t">{{ t }}</li></ol>
                  <ul v-else class="status__list"><li v-for="t in INFO[lvl].todo" :key="t">{{ t }}</li></ul>
                  <p v-if="data.status.landslide.reasons.length" class="status__why">Dasar status: {{ data.status.landslide.reasons.join(', ') }}.</p>
                </div>
              </div>
              <article v-if="AIR" class="card air">
                <div class="kpi__top"><span>{{ AIR.label }}</span><component :is="AIR.icon" class="ic" aria-hidden="true" /></div>
                <p class="kpi__val">{{ AIR.value }}<small>{{ AIR.unit }}</small></p>
                <div class="kpi__foot"><span class="tag tag--normal">{{ AIR.word }}</span><span v-if="data.mode === 'demo'">{{ SRC[AIR.src] }}</span></div>
              </article>
            </section>
            <section id="peta" class="s7" aria-labelledby="h-peta">
              <div class="card mapcard">
                <h2 id="h-peta" class="card__title"><MapPin class="ic" aria-hidden="true" />Lokasi pemantauan</h2>
                <LocationMap :station="data.station" :weather-point="data.weatherPoint" :quake="data.earthquake" :level="lvl" />
                <dl class="coords">
                  <div>
                    <dt>Titik pemantauan</dt>
                    <dd>{{ coord(data.station.lat, data.station.lng) }}</dd>
                    <dd class="muted">Diatur manual. Belum tentu titik alat yang sebenarnya.</dd>
                  </div>
                  <div v-if="data.weatherPoint">
                    <dt>Titik data cuaca (Open-Meteo)</dt>
                    <dd>{{ coord(data.weatherPoint.lat, data.weatherPoint.lng) }}<template v-if="data.weatherPoint.elevationM != null"> · {{ fmt(data.weatherPoint.elevationM) }} m</template></dd>
                    <dd class="muted">Dari kotak data sekitar titik ini, bukan alat di lereng.</dd>
                  </div>
                  <div v-if="data.earthquake?.lat != null && data.earthquake?.lng != null">
                    <dt>Pusat gempa terakhir (BMKG)</dt>
                    <dd>{{ coord(data.earthquake.lat, data.earthquake.lng) }}</dd>
                  </div>
                </dl>
              </div>
            </section>
          </div>

          <!-- kondisi alat -->
          <article class="card" aria-labelledby="h-alat">
            <h2 id="h-alat" class="card__title"><Cpu class="ic" aria-hidden="true" />Kondisi alat</h2>
            <div class="dev">
              <div v-for="r in deviceRows" :key="r.label" class="dev__item">
                <component :is="r.icon" class="ic" aria-hidden="true" />{{ r.label }}
                <span class="tag" :class="`tag--${r.level}`">{{ r.word }}</span>
              </div>
            </div>
          </article>

          <!-- arti level -->
          <section id="level" class="card" aria-labelledby="h-level">
            <h2 id="h-level" class="card__title"><ShieldCheck class="ic" aria-hidden="true" />Arti tingkat bahaya</h2>
            <div class="levels">
              <div v-for="l in LEVELS" :key="l" class="level" :class="[`lv-${l}`, { 'level--now': l === lvl }]">
                <component :is="LEVEL_ICON[l]" class="ic" aria-hidden="true" />
                <b>{{ INFO[l].label }}</b>
                <span>{{ INFO[l].legend }}</span>
                <em v-if="l === lvl">Aktif</em>
              </div>
            </div>
          </section>

          <!-- tanda longsor -->
          <section id="tanda" aria-labelledby="h-tanda">
            <h2 id="h-tanda" class="sec-h"><BookOpen class="ic" aria-hidden="true" />Kenali tanda longsor</h2>
            <ul class="signs">
              <li v-for="(s, i) in SIGNS" :key="s.t" v-reveal="i" class="card card--hover sign">
                <span class="chip-ic"><component :is="s.i" class="ic" :size="18" aria-hidden="true" /></span>
                <p>{{ s.t }}</p>
              </li>
            </ul>
          </section>

          <section v-if="data.mode === 'demo'" class="card sim" aria-labelledby="h-sim">
            <h2 id="h-sim" class="card__title"><SlidersHorizontal class="ic" aria-hidden="true" />Panel simulasi</h2>
            <div class="sim__row" role="group" aria-label="Skenario">
              <button v-for="s in SCENARIOS" :key="s.id" class="btn btn--sm" :class="{ 'btn--on': sim.scenario === s.id }" :aria-pressed="sim.scenario === s.id" @click="setSim({ scenario: s.id })">{{ s.label }}</button>
            </div>
            <label class="sim__check">
              <input type="checkbox" :checked="sim.quake" @change="setSim({ quake: ($event.target as HTMLInputElement).checked })" />
              Simulasikan gempa dekat lokasi
            </label>
          </section>
        </template>

        <p class="credit">Sumber data: BMKG (gempa), Open-Meteo (cuaca). Kontak dan koordinasi: BPBD Kudus · Destana Japan · Tangguh Bencana.</p>
      </main>
    </div>

    <!-- panel kanan -->
    <aside class="rail" data-lenis-prevent aria-label="Notifikasi dan kontak">
      <section class="rail__sec">
        <h2>Notifikasi</h2>
        <ul>
          <li v-for="n in notes" :key="n.text" class="ni" :class="`lv-${n.level}`">
            <span class="ni__ic"><component :is="n.icon" class="ic" aria-hidden="true" /></span>
            <p>{{ n.text }}<small v-if="n.time">{{ n.time }}</small></p>
          </li>
        </ul>
      </section>
      <hr class="rail__sep" />
      <section class="rail__sec">
        <h2>Gempa terakhir</h2>
        <div v-if="quake" class="qk">
          <p class="qk__mag">M {{ fmt(quake.magnitude, 1) }}</p>
          <div>
            <p>{{ quake.region }}</p>
            <small>{{ quakeAgo }}<template v-if="quake.distanceKm != null"> · {{ fmt(quake.distanceKm) }} km dari lokasi</template><template v-if="quake.depthKm != null"> · dalam {{ fmt(quake.depthKm) }} km</template></small>
            <span v-if="data" class="tag" :class="`tag--${data.status.earthquake.level}`">{{ INFO[data.status.earthquake.level].label }}</span>
          </div>
        </div>
        <p v-else class="muted small">Data gempa belum tersedia.</p>
      </section>
      <hr class="rail__sep" />
      <section class="rail__sec">
        <h2>Kontak darurat</h2>
        <div v-for="(c, i) in contacts" :key="c.label" class="cr" :class="{ 'cr--main': i === 0 }">
          <span>{{ c.label }}<small>{{ c.value || 'Nomor belum diisi' }}</small></span>
          <a v-if="c.value" class="cr__call" :href="tel(c.value)" :aria-label="`Telepon ${c.label}`"><Phone class="ic" :size="15" aria-hidden="true" /></a>
        </div>
        <a v-if="config.public.telegramUrl" class="btn btn--ghost btn--sm" :href="config.public.telegramUrl as string" target="_blank" rel="noopener"><Send class="ic" :size="15" aria-hidden="true" />Gabung Telegram</a>
      </section>
    </aside>
  </div>
</template>
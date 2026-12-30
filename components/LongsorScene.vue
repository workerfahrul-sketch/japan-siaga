<script setup lang="ts">
import { ArrowLeft, ArrowRight, ArrowDown, RotateCcw, ChevronDown } from 'lucide-vue-next'
import type { Level, MonitoringResponse } from '~/types/monitoring'
import { STAGES } from '~/lib/longsor/stages'

// Satu panel gabungan: status + teks tahap + data sensor + navigasi tahap.
// Teks semua tahap tetap dirender di HTML (bagus untuk SEO); hanya tahap aktif yang terlihat.
const kick = (k: string) => k.replace(/^\d+\s·\s/, '')
const pad = (n: number) => String(n).padStart(2, '0')
const TOTAL = STAGES.length

const props = defineProps<{
  monitoring: MonitoringResponse | null | undefined
  error: unknown
}>()

const { $lenis } = useNuxtApp()
const pendingHash = useState<string>('pendingHash', () => '')
const rootEl = ref<HTMLElement | null>(null)
const ready = ref(false)
const failed = ref(false)
const active = ref(0)
const collapsed = ref(false)
let scene: {
  begin: () => void
  destroy: () => void
  update: (reading: MonitoringResponse | null, stale: boolean) => void
  focusStatus: (level: Level) => void
  relayout: () => void
} | null = null
let safety: ReturnType<typeof setTimeout> | undefined
let sceneReady = false
let didFocusStatus = false

// Perpindahan tahap: mulai pelan, cepat di tengah, melambat di akhir (ease-in-out),
// dan durasinya menyesuaikan jarak supaya lompat jauh pun tetap halus, tidak kaget.
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches
function smoothTo(el: HTMLElement) {
  if (!$lenis) return el.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth' })
  const screens = Math.abs(el.getBoundingClientRect().top) / Math.max(1, innerHeight)
  $lenis.scrollTo(el, { duration: reduceMotion() ? 0 : Math.min(3.4, 1.4 + screens * 0.55), easing: easeInOut, lock: true })
}
function go(n: number) {
  const i = Math.max(0, Math.min(TOTAL - 1, n))
  const el = document.getElementById(`stage-${i + 1}`)
  if (el) smoothTo(el)
}
function restart() {
  if (rootEl.value) smoothTo(rootEl.value)
}

function finish() {
  if (ready.value) return
  clearTimeout(safety)
  ready.value = true
  scene?.begin()
  $lenis?.start()
  if (pendingHash.value) {
    const h = pendingHash.value
    pendingHash.value = ''
    setTimeout(() => $lenis?.scrollTo(h, { duration: 1.6 }), 400)
  }
}

function updateScene() {
  scene?.update(props.monitoring ?? null, !!props.error)
  if (!sceneReady || didFocusStatus || !props.monitoring) return
  scene!.focusStatus(props.monitoring.status.landslide.level)
  didFocusStatus = true
}

watch(() => [props.monitoring, props.error], updateScene, { immediate: true, deep: true })
// Panel diciutkan/dibuka di HP: kamera menyesuaikan area gunung yang terlihat.
watch(collapsed, () => nextTick(() => scene?.relayout()))

// Cadangan bila WebGL gagal: tahap aktif dihitung dari posisi gulir.
function onFallbackScroll() {
  const r = rootEl.value?.getBoundingClientRect()
  if (!r) return
  const span = Math.max(1, r.height - innerHeight)
  active.value = Math.min(TOTAL - 1, Math.max(0, Math.floor((-r.top / span) * TOTAL)))
}

onMounted(() => {
  $lenis?.stop() // kunci scroll selama intro
  safety = setTimeout(finish, 9000) // jaga-jaga supaya layar pembuka tidak tersangkut
  requestAnimationFrame(() =>
    setTimeout(async () => {
      try {
        const { initLongsorScene } = await import('~/lib/longsor/scene')
        scene = initLongsorScene(rootEl.value!, {
          lenis: $lenis,
          onStage: (i: number) => (active.value = i),
          onReady: () => {
            setTimeout(() => {
              sceneReady = true
              finish()
              updateScene()
            }, 450)
          },
        })
        updateScene()
      } catch (e) {
        console.error('Scene 3D gagal dimuat', e)
        failed.value = true
        addEventListener('scroll', onFallbackScroll, { passive: true })
        finish()
      }
    }, 60),
  )
})

onBeforeUnmount(() => {
  clearTimeout(safety)
  removeEventListener('scroll', onFallbackScroll)
  scene?.destroy()
  $lenis?.start()
})
</script>

<template>
  <section id="simulasi" ref="rootEl" class="lg-root"
    :class="{ 'lg-ready': ready, 'lg-failed': failed, 'lg-collapsed': collapsed }"
    aria-label="Simulasi 3D proses longsor">
    <div class="lg-intro" aria-hidden="true">
      <div class="lg-intro__in">
        <img class="lg-intro__mark" src="/favicon.svg" alt="" width="56" height="56" />
        <b>Japan Tangguh Bencana</b>
        <span>Menyiapkan simulasi 3D…</span>
        <em></em>
      </div>
    </div>

    <div class="lg-stage">
      <canvas class="lg-canvas" data-ui="gl" aria-hidden="true"></canvas>
      <div class="lg-bar" data-ui="bar" aria-hidden="true"></div>

      <!-- panel gabungan -->
      <aside class="lg-panel" data-ui="panel" aria-label="Simulasi longsor: tahap dan data sensor">
        <header class="lg-ph">
          <span class="lg-badge" data-ui="lvl" aria-live="polite">MEMUAT</span>
          <span class="lg-mode" data-ui="mode">Menghubungkan data…</span>
          <span class="lg-count" :aria-label="`Tahap ${active + 1} dari ${TOTAL}`"><b>{{ pad(active + 1) }}</b>/{{
            pad(TOTAL) }}</span>
          <button class="lg-collapse" type="button" :aria-expanded="!collapsed"
            :aria-label="collapsed ? 'Tampilkan penjelasan' : 'Ciutkan penjelasan'" @click="collapsed = !collapsed">
            <ChevronDown class="ic" :size="18" />
          </button>
        </header>

        <div class="lg-body">
          <div class="lg-slides">
            <article v-for="(s, i) in STAGES" :key="s.k" class="lg-slide" :class="{ on: i === active }"
              :aria-hidden="i !== active">
              <p class="lg-kick">Tahap {{ i + 1 }} · {{ kick(s.k) }}</p>
              <h1 v-if="i === 0" class="lg-title">Dari hujan sampai longsor</h1>
              <h2 v-else class="lg-title">{{ s.h }}</h2>
              <p class="lg-lead">{{ s.p }}</p>
              <p class="lg-short">{{ s.d }}</p>
              <ul class="lg-tags">
                <li v-for="t in s.t" :key="t">{{ t }}</li>
              </ul>
            </article>
          </div>

          <div class="lg-metrics" aria-label="Nilai sensor">
            <div class="lg-metric" style="--g:var(--g-rain)"><span>Curah hujan</span><b><em
                  data-ui="v-rain">—</em><small>mm/jam</small></b><u></u></div>
            <div class="lg-metric" style="--g:var(--g-moist)"><span>Kelembapan</span><b><em
                  data-ui="v-moist">—</em><small>%</small></b><u></u></div>
            <div class="lg-metric" style="--g:var(--g-tilt)"><span>Kemiringan</span><b><em
                  data-ui="v-tilt">—</em><small>°</small></b><u></u></div>
            <div class="lg-metric" style="--g:var(--g-vib)"><span>Getaran</span><b><em
                  data-ui="v-vibration">—</em><small>g</small></b><u></u></div>
          </div>

          <div class="lg-ews" data-ui="ews">
            <span class="lg-lamp" aria-hidden="true"></span>
            <span data-ui="ews-t">STATUS: MEMUAT</span>
          </div>
          <p class="lg-note">Visualisasi edukasi, bukan rekaman kondisi lereng atau aktivasi sirine nyata.</p>
        </div>

        <footer class="lg-pf">
          <button class="lg-nav-btn" type="button" :disabled="active === 0" aria-label="Tahap sebelumnya"
            @click="go(active - 1)">
            <ArrowLeft class="ic" :size="18" />
          </button>
          <nav class="lg-steps" aria-label="Pilih tahap simulasi">
            <button v-for="(s, i) in STAGES" :key="s.k" type="button" :class="{ done: i < active, cur: i === active }"
              :aria-label="`Tahap ${i + 1}: ${s.st}`" :aria-current="i === active ? 'step' : undefined" :title="s.st"
              @click="go(i)"></button>
          </nav>
          <button v-if="active === 0" class="lg-cta" type="button" @click="go(1)">Mulai
            <ArrowDown class="ic" :size="16" />
          </button>
          <template v-else-if="active === TOTAL - 1">
            <button class="lg-nav-btn" type="button" aria-label="Ulangi dari awal" title="Ulangi" @click="restart">
              <RotateCcw class="ic" :size="17" />
            </button>
            <NuxtLink class="lg-cta" to="/pantauan">Status lereng
              <ArrowRight class="ic" :size="16" />
            </NuxtLink>
          </template>
          <button v-else class="lg-nav-btn lg-nav-btn--solid" type="button" aria-label="Tahap berikutnya"
            @click="go(active + 1)">
            <ArrowRight class="ic" :size="18" />
          </button>
        </footer>
      </aside>
    </div>

    <!-- Penanda gulir: tiap tahap = satu layar. Scene membaca posisi gulir dari sini. -->
    <div class="lg-main" aria-hidden="true">
      <div v-for="(s, i) in STAGES" :id="`stage-${i + 1}`" :key="s.k" class="lg-step"></div>
    </div>
  </section>
</template>

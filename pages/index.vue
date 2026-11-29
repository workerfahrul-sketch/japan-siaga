<script setup lang="ts">
import {
  Radio, Calculator, BellRing, ShieldCheck, Eye, TriangleAlert, Siren,
  Split, TreePine, Droplets, Volume2, BookOpen, Gauge, ScanSearch,
} from 'lucide-vue-next'
import type { MonitoringResponse } from '~/types/monitoring'

// SEO halaman landing (judul, deskripsi, Open Graph, data terstruktur) ada di sini.
const config = useRuntimeConfig()
const siteUrl = (config.public.siteUrl as string) || 'https://geosiaga.example'
const title = 'GeoSiaga · Dari Hujan sampai Longsor, EWS Desa Japan Kudus'
const description = 'Simulasi 3D proses longsor, status lereng terkini, curah hujan, dan gempa untuk warga Desa Japan, Kecamatan Dawe, Kudus. Kenali tanda dan tingkat bahaya sebelum terlambat.'
useSeoMeta({
  title,
  description,
  ogTitle: title,
  ogDescription: description,
  ogType: 'website',
  ogUrl: siteUrl,
  ogLocale: 'id_ID',
  ogImage: `${siteUrl}/og-image.png`,
  twitterCard: 'summary_large_image',
  twitterTitle: title,
  twitterDescription: description,
  twitterImage: `${siteUrl}/og-image.png`,
})
useHead({
  link: [{ rel: 'canonical', href: siteUrl }],
  script: [
    {
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'WebSite', name: 'GeoSiaga', url: siteUrl, inLanguage: 'id', description },
          {
            '@type': 'WebPage',
            name: title,
            url: siteUrl,
            inLanguage: 'id',
            description,
            primaryImageOfPage: `${siteUrl}/og-image.png`,
            about: { '@type': 'Thing', name: 'Sistem peringatan dini (EWS) tanah longsor' },
          },
          {
            '@type': 'Organization',
            name: 'GeoSiaga EWS Desa Japan',
            url: siteUrl,
            logo: `${siteUrl}/icon-512.png`,
            areaServed: { '@type': 'AdministrativeArea', name: 'Desa Japan, Kecamatan Dawe, Kabupaten Kudus, Jawa Tengah' },
          },
        ],
      }),
    },
  ],
})

const { data, error, refresh } = useFetch<MonitoringResponse>('/api/monitoring', {
  server: false,
  lazy: true,
  key: 'ls-monitoring',
})
let pollTimer: ReturnType<typeof setInterval> | undefined

onMounted(() => {
  pollTimer = setInterval(() => refresh(), 30_000)
})

onBeforeUnmount(() => clearInterval(pollTimer))

const pad = (n: number) => String(n).padStart(2, '0')

const SIGNS = [
  { i: Split, t: 'Muncul retakan baru di tanah atau dinding rumah.' },
  { i: TreePine, t: 'Pohon, tiang, atau pagar mulai miring.' },
  { i: Droplets, t: 'Mata air atau sungai tiba-tiba keruh atau berhenti mengalir.' },
  { i: Volume2, t: 'Terdengar suara gemuruh dari arah lereng.' },
]
const HOW = [
  { i: Radio, t: 'Sensor membaca', d: 'Curah hujan, kelembapan tanah, kemiringan, dan getaran diukur terus-menerus di lereng.' },
  { i: Calculator, t: 'Status dihitung', d: 'Data dibandingkan dengan ambang batas, lalu menjadi Normal, Waspada, Siaga, atau Bahaya.' },
  { i: BellRing, t: 'Warga diperingatkan', d: 'Status tampil di web, dan pada level tinggi sirine serta pesan peringatan diaktifkan.' },
]
const LEVELS = [
  { l: 'normal', i: ShieldCheck, n: 'NORMAL', d: 'Aman. Beraktivitas seperti biasa.' },
  { l: 'waspada', i: Eye, n: 'WASPADA', d: 'Hujan lebat. Tetap pantau dan siapkan tas darurat.' },
  { l: 'siaga', i: TriangleAlert, n: 'SIAGA', d: 'Tanah jenuh. Siap-siap, jauhi tepi lereng.' },
  { l: 'bahaya', i: Siren, n: 'BAHAYA', d: 'Segera evakuasi ke titik kumpul.' },
]
</script>

<template>
  <main>
    <LongsorScene :monitoring="data" :error="error" />
    <LiveStrip :monitoring="data" :error="error" />

    <section id="edukasi" class="edu" aria-labelledby="edu-h">
      <div class="edu__in">
        <header class="edu__head">
          <span class="eyebrow">Edukasi</span>
          <h2 id="edu-h">Kenali dan siaga</h2>
          <p class="edu__lead">Longsor jarang datang tiba-tiba. Biasanya ada tanda dan perubahan data lebih dulu. Pelajari cara kerja EWS, arti tiap status, dan tanda-tanda yang bisa kamu lihat sendiri.</p>
        </header>

        <div class="edu__group">
          <h3 class="edu__gh"><Gauge class="ic" aria-hidden="true" />Cara kerja EWS</h3>
          <ol class="edu__grid edu__grid--3">
            <li v-for="(h, i) in HOW" :key="h.t" v-reveal="i" class="card card--hover edu__item">
              <div class="edu__top">
                <span class="chip-ic"><component :is="h.i" class="ic" :size="20" aria-hidden="true" /></span>
                <span class="step-no">LANGKAH {{ pad(i + 1) }}</span>
              </div>
              <h4>{{ h.t }}</h4>
              <p>{{ h.d }}</p>
            </li>
          </ol>
        </div>

        <div class="edu__group">
          <h3 class="edu__gh"><ScanSearch class="ic" aria-hidden="true" />Arti tingkat bahaya</h3>
          <ul class="edu__grid edu__grid--4">
            <li v-for="(x, i) in LEVELS" :key="x.l" v-reveal="i" class="edu__lvl" :class="`lv-${x.l}`">
              <component :is="x.i" class="ic" aria-hidden="true" />
              <b>{{ x.n }}</b>
              <p>{{ x.d }}</p>
            </li>
          </ul>
        </div>

        <div class="edu__group">
          <h3 class="edu__gh"><BookOpen class="ic" aria-hidden="true" />Tanda-tanda longsor</h3>
          <ul class="edu__grid edu__grid--4">
            <li v-for="(s, i) in SIGNS" :key="s.t" v-reveal="i" class="card card--hover edu__sign">
              <span class="chip-ic"><component :is="s.i" class="ic" :size="20" aria-hidden="true" /></span>
              <p>{{ s.t }}</p>
            </li>
          </ul>
        </div>
      </div>
    </section>

    <SiteFooter />
  </main>
</template>

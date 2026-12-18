// Semua pengaturan bisa diubah lewat file .env (lihat .env.example).
// Nama variabel .env mengikuti pola NUXT_<NAMA_KEY>, misalnya NUXT_DATA_MODE.
export default defineNuxtConfig({
  compatibilityDate: '2025-01-01',
  devtools: { enabled: false },
  css: ['~/assets/main.css', '~/assets/longsor.css', '~/assets/site.css'],

  // Kecepatan: halaman statis di-prerender, aset berhash di-cache lama, file dikompres.
  routeRules: {
    '/': { prerender: true },
    '/pantauan': { prerender: true },
    '/_nuxt/**': { headers: { 'cache-control': 'public, max-age=31536000, immutable' } },
    '/og-image.png': { headers: { 'cache-control': 'public, max-age=86400' } },
    '/models/**': { headers: { 'cache-control': 'public, max-age=31536000, immutable' } },
    '/api/**': { headers: { 'cache-control': 'no-store' } },
  },
  nitro: { compressPublicAssets: true },
  // Port berbeda dari frontend Desa Japan yang memakai 3000.
  devServer: { port: Number(process.env.NUXT_PORT ?? 3001) },

  app: {
    pageTransition: { name: 'page', mode: 'out-in' },
    head: {
      htmlAttrs: { lang: 'id' },
      title: 'GeoSiaga · EWS Longsor Desa Japan',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'description', content: 'Simulasi 3D proses longsor, status lereng, curah hujan, dan gempa terkini untuk warga Desa Japan, Kudus.' },
        { name: 'theme-color', content: '#0b3b2a' },
        { name: 'color-scheme', content: 'dark' },
        { name: 'author', content: 'GeoSiaga · EWS Longsor Desa Japan' },
        { name: 'keywords', content: 'EWS longsor, peringatan dini longsor, Desa Japan, Dawe, Kudus, simulasi 3D longsor, curah hujan, mitigasi bencana' },
        { name: 'format-detection', content: 'telephone=no' },
        { name: 'robots', content: 'index, follow, max-image-preview:large' },
        { property: 'og:site_name', content: 'GeoSiaga' },
        { property: 'og:image:width', content: '1200' },
        { property: 'og:image:height', content: '630' },
        { property: 'og:image:alt', content: 'GeoSiaga: simulasi 3D dan pantauan longsor Desa Japan, Kudus' },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'icon', type: 'image/png', sizes: '192x192', href: '/icon-192.png' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' },
        { rel: 'manifest', href: '/site.webmanifest' },
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        // Font dimuat tanpa memblokir tampilan awal (media=print lalu diganti all), hanya bobot yang dipakai.
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Poppins:wght@500;600;700&display=swap',
          media: 'print',
          onload: "this.media='all'",
        },
      ],
      noscript: [
        { innerHTML: '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Poppins:wght@500;600;700&display=swap">' },
      ],
    },
  },
  runtimeConfig: {
    // URL privat backend bersama; dipakai oleh endpoint server Nuxt sebagai proxy.
    ewsApiUrl: process.env.NUXT_EWS_API_URL || '',
    // 'demo' = Open-Meteo + BMKG + simulator. 'live' = data dari alat tim electrical.
    dataMode: 'demo',
    stationId: 'japan-01',
    stationName: 'Lereng Dukuh Japan Lor, Desa Japan, Kec. Dawe, Kab. Kudus',
    // SEMENTARA: titik tengah Kecamatan Dawe (GeoNames NGA). Desa Japan ada di lereng, tidak persis di titik ini.
    // Ganti dengan koordinat alat yang sebenarnya.
    stationLat: -6.7086,
    stationLng: 110.8917,
    // Hanya dipakai saat dataMode = 'live'
    liveApiUrl: '',
    liveApiToken: '',
    public: {
      // Alamat situs final (tanpa garis miring di akhir). Dipakai untuk canonical, Open Graph, dan sitemap.
      siteUrl: '',
      telegramUrl: '',
      contactBpbd: '',
      contactKarangTaruna: '',
      contactPosko: '',
    },
  },
})

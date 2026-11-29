// Direktif v-reveal: kartu muncul halus saat digulir ke layar.
// Aman untuk SEO dan tanpa "kedip": elemen yang sudah terlihat saat halaman dibuka dibiarkan apa adanya,
// hanya elemen di bawah layar yang disembunyikan sebentar lalu dimunculkan. Konten tetap ada di HTML server.
// Pakai: <div v-reveal="indeks">  (indeks dipakai untuk jeda bertahap antar kartu).
export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.vueApp.directive('reveal', {
    getSSRProps: () => ({}),
    mounted(el: HTMLElement, binding) {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return
      const rect = el.getBoundingClientRect()
      if (rect.top < window.innerHeight * 0.95) return // sudah terlihat

      const step = Number(binding.value) || 0
      el.style.setProperty('--d', `${(step % 4) * 80}ms`)
      el.classList.add('rv')
      const io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue
            el.classList.add('in')
            io.disconnect()
            // Setelah animasi selesai, lepas kelas supaya hover/transform kartu normal kembali.
            setTimeout(() => { el.classList.remove('rv', 'in'); el.style.removeProperty('--d') }, 900 + (step % 4) * 80)
          }
        },
        { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
      )
      io.observe(el)
    },
  })
})

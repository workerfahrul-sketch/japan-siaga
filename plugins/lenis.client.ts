import Lenis from 'lenis'

// Smooth scroll untuk seluruh situs (landing dan dashboard).
// - Roda mouse / trackpad: dihaluskan dengan easing eksponensial (terasa "meluncur", bukan patah-patah).
// - Layar sentuh: memakai scroll bawaan browser (paling ringan dan paling natural di HP).
// - prefers-reduced-motion: smooth scroll dimatikan.
// Elemen yang punya scroll sendiri (kartu 3D, dll.) cukup diberi atribut data-lenis-prevent.
export default defineNuxtPlugin((nuxtApp) => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  const lenis = new Lenis({
    duration: 1.2,
    easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: !reduce,
    wheelMultiplier: 0.9,
    touchMultiplier: 1,
    syncTouch: false,
  })

  let id = requestAnimationFrame(function loop(t) {
    lenis.raf(t)
    id = requestAnimationFrame(loop)
  })

  // Tab tidak terlihat: hentikan loop supaya hemat baterai.
  const onVisibility = () => {
    cancelAnimationFrame(id)
    if (document.visibilityState === 'visible') {
      id = requestAnimationFrame(function loop(t) {
        lenis.raf(t)
        id = requestAnimationFrame(loop)
      })
    }
  }
  document.addEventListener('visibilitychange', onVisibility)

  // Pindah halaman: mulai dari atas; hitung ulang tinggi dokumen.
  const router = useRouter()
  router.afterEach((to, from) => {
    if (to.path !== from.path && !to.hash) lenis.scrollTo(0, { immediate: true, force: true })
  })
  nuxtApp.hook('page:finish', () => lenis.resize())

  return { provide: { lenis } }
})

// sitemap.xml dinamis. Tambahkan halaman baru di daftar PAGES.
const PAGES = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/pantauan', changefreq: 'always', priority: '0.9' },
]

export default defineEventHandler((event) => {
  const base = ((useRuntimeConfig(event).public.siteUrl as string) || getRequestURL(event).origin).replace(/\/$/, '')
  const today = new Date().toISOString().slice(0, 10)
  const urls = PAGES.map(
    (p) => `  <url><loc>${base}${p.path}</loc><lastmod>${today}</lastmod><changefreq>${p.changefreq}</changefreq><priority>${p.priority}</priority></url>`,
  ).join('\n')
  setHeader(event, 'content-type', 'application/xml; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=3600')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
})

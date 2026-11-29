// robots.txt dibuat dinamis supaya alamat sitemap mengikuti NUXT_PUBLIC_SITE_URL.
export default defineEventHandler((event) => {
  const base = (useRuntimeConfig(event).public.siteUrl as string) || getRequestURL(event).origin
  setHeader(event, 'content-type', 'text/plain; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=3600')
  return `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${base}/sitemap.xml\n`
})

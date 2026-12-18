import { getReading } from '../utils/adapter'
import { computeStatus } from '../utils/status'

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const cfg = useRuntimeConfig(event) as any
  if (cfg.ewsApiUrl) {
    try {
      const response = await $fetch<{ data: any }>(`${String(cfg.ewsApiUrl).replace(/\/$/, '')}/api/v1/ews/monitoring`, { timeout: 12000, retry: 0 })
      return response.data
    } catch (error: any) {
      throw createError({ statusCode: error?.statusCode ?? 503, statusMessage: 'Backend EWS belum tersedia' })
    }
  }
  try {
    const reading = await getReading(cfg)
    return { ...reading, status: computeStatus(reading) }
  } catch (e: any) {
    throw createError({ statusCode: 503, statusMessage: 'Data alat tidak tersedia', data: { detail: e.message } })
  }
})

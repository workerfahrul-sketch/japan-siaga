import { getReading } from '../utils/adapter'
import { computeStatus } from '../utils/status'

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const cfg = useRuntimeConfig(event) as any
  try {
    const reading = await getReading(cfg)
    return { ...reading, status: computeStatus(reading) }
  } catch (e: any) {
    throw createError({ statusCode: 503, statusMessage: 'Data alat tidak tersedia', data: { detail: e.message } })
  }
})

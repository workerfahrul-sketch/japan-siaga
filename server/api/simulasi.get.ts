import { getSimulation } from '../utils/simulator'

export default defineEventHandler((event) => {
  const cfg = useRuntimeConfig(event) as any
  if (cfg.dataMode !== 'demo') throw createError({ statusCode: 404 })
  return getSimulation()
})

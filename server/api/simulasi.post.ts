import { getSimulation, setSimulation } from '../utils/simulator'

export default defineEventHandler(async (event) => {
  const cfg = useRuntimeConfig(event) as any
  if (cfg.dataMode !== 'demo') throw createError({ statusCode: 404 })
  const body = await readBody(event)
  setSimulation({ scenario: body?.scenario, quake: body?.quake })
  return getSimulation()
})

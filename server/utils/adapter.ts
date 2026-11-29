import type { Device, Reading, Sensors, SensorKey, SourceKind } from '../../types/monitoring'
import { fetchQuake, fetchWeather, getJson } from './sources'
import { applySimulation } from './simulator'

export interface AdapterConfig {
  dataMode: string
  stationId: string
  stationName: string
  stationLat: number | string
  stationLng: number | string
  liveApiUrl: string
  liveApiToken: string
}

const KEYS: SensorKey[] = ['airTempC', 'airHumidityPct', 'soilMoisturePct', 'rainfallMmPerH', 'tiltDeg', 'vibration']
const allSources = (s: SourceKind): Record<SensorKey, SourceKind> =>
  Object.fromEntries(KEYS.map((k) => [k, s])) as Record<SensorKey, SourceKind>

export async function getReading(cfg: AdapterConfig): Promise<Reading> {
  const lat = Number(cfg.stationLat)
  const lng = Number(cfg.stationLng)
  const station = { id: cfg.stationId, name: cfg.stationName, lat, lng }
  const warnings: string[] = []

  // Gempa selalu dari BMKG, karena alat lereng tidak mengukur gempa se-Indonesia.
  let quake: Reading['earthquake'] = null
  try {
    quake = await fetchQuake(lat, lng)
  } catch (e: any) {
    warnings.push(`Data gempa BMKG tidak bisa diambil (${e.message})`)
  }

  if (cfg.dataMode === 'live') {
    // MODE LIVE: tidak ada cadangan simulasi. Kalau alat tidak menjawab, biarkan error
    // supaya web menampilkan "tidak ada data", bukan angka palsu.
    const { sensors, device, timestamp } = await readLiveDevice(cfg)
    return { station, timestamp, mode: 'live', sensors, sources: allSources('alat'), device, weatherPoint: null, earthquake: quake, warnings }
  }

  // MODE DEMO
  let sources = allSources('open-meteo')
  let sensors: Sensors
  let weatherPoint: Reading['weatherPoint'] = null
  // Waktu data = waktu pengamatan cuaca dari Open-Meteo. Kalau gagal, pakai waktu sekarang (data sudah simulasi penuh).
  let timestamp = new Date().toISOString()
  try {
    const { observedAt, point, ...values } = await fetchWeather(lat, lng)
    sensors = { ...values, tiltDeg: 0, vibration: 0 }
    weatherPoint = point
    timestamp = observedAt
  } catch (e: any) {
    warnings.push(`Data cuaca Open-Meteo tidak bisa diambil, memakai nilai simulasi (${e.message})`)
    sensors = { airTempC: 29, airHumidityPct: 75, soilMoisturePct: 40, rainfallMmPerH: 0, tiltDeg: 0, vibration: 0 }
    sources = allSources('simulasi')
  }
  const sim = applySimulation(sensors, sources, quake, Date.now(), { lat, lng })
  const device: Device = { solar: 'baik', signal: 'terhubung', batteryPct: 94 }
  return {
    station,
    timestamp,
    mode: 'demo',
    sensors: sim.sensors,
    sources: sim.sources,
    device,
    weatherPoint,
    earthquake: sim.earthquake,
    warnings,
  }
}

// ============================================================================
// TITIK INTEGRASI TIM ELECTRICAL
// Saat API alat sudah jadi: isi NUXT_LIVE_API_URL dan NUXT_LIVE_API_TOKEN di .env,
// set NUXT_DATA_MODE=live, lalu sesuaikan fungsi mapLive() di bawah dengan format JSON mereka.
// Bagian lain web tidak perlu diubah.
// ============================================================================
export async function readLiveDevice(cfg: AdapterConfig): Promise<{ sensors: Sensors; device: Device; timestamp: string }> {
  if (!cfg.liveApiUrl) throw new Error('NUXT_LIVE_API_URL belum diisi')
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (cfg.liveApiToken) headers.Authorization = `Bearer ${cfg.liveApiToken}`
  // Tanpa cadangan data lama: data alat harus segar, jadi tidak memakai cache.
  const raw = await getJson(cfg.liveApiUrl, { headers })
  return mapLive(raw)
}

// Format yang diharapkan saat ini sama dengan "kontrak data" yang disepakati:
// { timestamp, sensors: { airTempC, airHumidityPct, soilMoisturePct, rainfallMmPerH, tiltDeg, vibration },
//   device: { solar, signal, batteryPct } }
export function mapLive(raw: any): { sensors: Sensors; device: Device; timestamp: string } {
  const s = raw?.sensors
  if (!s) throw new Error('Respons alat tidak punya field "sensors"')
  const sensors = {} as Sensors
  for (const k of KEYS) {
    const v = Number(s[k])
    if (!Number.isFinite(v)) throw new Error(`Nilai sensor "${k}" tidak valid`)
    sensors[k] = v
  }
  const d = raw.device ?? {}
  const device: Device = {
    solar: d.solar === 'bermasalah' ? 'bermasalah' : 'baik',
    signal: d.signal === 'terputus' ? 'terputus' : 'terhubung',
    batteryPct: Number.isFinite(Number(d.batteryPct)) ? Number(d.batteryPct) : 0,
  }
  const ts = Date.parse(raw.timestamp)
  if (!Number.isFinite(ts)) throw new Error('Field "timestamp" tidak valid')
  return { sensors, device, timestamp: new Date(ts).toISOString() }
}

import type { Earthquake } from '../../types/monitoring'

// Penyimpan sementara supaya API gratis tidak dipanggil berlebihan.
const memo = new Map<string, { t: number; v: unknown }>()

export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = memo.get(key)
  if (hit && Date.now() - hit.t < ttlMs) return hit.v as T
  try {
    const v = await fn()
    memo.set(key, { t: Date.now(), v })
    return v
  } catch (e) {
    if (hit) return hit.v as T // pakai data lama bila pengambilan baru gagal
    throw e
  }
}

export function clearCache() {
  memo.clear()
}

export async function getJson(url: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(6000) })
  if (!res.ok) throw new Error(`${new URL(url).host} membalas ${res.status}`)
  return res.json()
}

export interface WeatherNow {
  airTempC: number
  airHumidityPct: number
  rainfallMmPerH: number
  soilMoisturePct: number
  observedAt: string // waktu pengamatan dari Open-Meteo (ISO), BUKAN waktu kita memanggil API
  point: { lat: number; lng: number; elevationM: number | null } // titik kotak data yang dipakai Open-Meteo
}

// Open-Meteo memberi kelembapan tanah dalam m³/m³. Jenuh kira-kira 0,5, jadi dibagi 0,5 lalu dikali 100 untuk jadi persen.
// Ini konversi kasar khusus tampilan demo.
const SOIL_SATURATION = 0.5

export async function fetchWeather(lat: number, lng: number): Promise<WeatherNow> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
    `&current=temperature_2m,relative_humidity_2m,precipitation` +
    `&hourly=soil_moisture_0_to_1cm&timezone=Asia%2FJakarta&forecast_days=1`
  const j = await cached(`weather:${lat},${lng}`, 5 * 60_000, () => getJson(url))

  const cur = j?.current
  if (!cur || typeof cur.temperature_2m !== 'number') throw new Error('Format Open-Meteo tidak dikenali')

  const hourKey = String(cur.time).slice(0, 13) + ':00'
  let idx = (j.hourly?.time ?? []).indexOf(hourKey)
  if (idx < 0) idx = 0
  const soilRaw = j.hourly?.soil_moisture_0_to_1cm?.[idx]
  const soil = typeof soilRaw === 'number' ? Math.min(100, Math.max(0, (soilRaw / SOIL_SATURATION) * 100)) : 40

  // current.time memakai zona Asia/Jakarta tanpa penanda zona, jadi ditambah +07:00.
  const obs = Date.parse(`${cur.time}+07:00`)
  const gLat = Number(j.latitude)
  const gLng = Number(j.longitude)

  return {
    airTempC: cur.temperature_2m,
    airHumidityPct: cur.relative_humidity_2m,
    rainfallMmPerH: cur.precipitation ?? 0,
    soilMoisturePct: soil,
    observedAt: new Date(Number.isFinite(obs) ? obs : Date.now()).toISOString(),
    point: {
      lat: Number.isFinite(gLat) ? gLat : lat,
      lng: Number.isFinite(gLng) ? gLng : lng,
      elevationM: typeof j.elevation === 'number' ? j.elevation : null,
    },
  }
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(lat2 - lat1)
  const dLon = rad(lon2 - lon1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

// Data gempa: BMKG (wajib mencantumkan BMKG sebagai sumber di tampilan).
export async function fetchQuake(lat: number, lng: number): Promise<Earthquake | null> {
  const j = await cached('bmkg:autogempa', 60_000, () => getJson('https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json'))
  const g = j?.Infogempa?.gempa
  if (!g) return null

  const [qLat, qLng] = String(g.Coordinates ?? '').split(',').map(Number)
  const depth = parseFloat(String(g.Kedalaman ?? ''))
  return {
    lat: Number.isFinite(qLat) ? qLat : null,
    lng: Number.isFinite(qLng) ? qLng : null,
    magnitude: parseFloat(g.Magnitude),
    region: String(g.Wilayah ?? ''),
    time: new Date(g.DateTime).toISOString(),
    depthKm: Number.isFinite(depth) ? depth : null,
    distanceKm: Number.isFinite(qLat) && Number.isFinite(qLng) ? haversineKm(lat, lng, qLat, qLng) : null,
    felt: String(g.Dirasakan ?? ''),
  }
}

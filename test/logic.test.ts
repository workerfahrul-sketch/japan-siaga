// Uji logika inti tanpa internet: fetch ditiru (mock).
import assert from 'node:assert/strict'
import { getReading, mapLive } from '../server/utils/adapter'
import { computeStatus, earthquakeLevel, landslideLevel } from '../server/utils/status'
import { setSimulation } from '../server/utils/simulator'
import { clearCache, haversineKm } from '../server/utils/sources'

const nowIso = new Date().toISOString()
// Open-Meteo memakai jam lokal Asia/Jakarta (UTC+7) tanpa penanda zona
const jakarta = new Date(Date.now() + 7 * 3_600_000).toISOString()
const obsTime = jakarta.slice(0, 16)
const hourKey = jakarta.slice(0, 13) + ':00'

const weatherJson = {
  latitude: -6.7,
  longitude: 110.875,
  elevation: 563,
  current: { time: obsTime, temperature_2m: 27.4, relative_humidity_2m: 81, precipitation: 0.6 },
  hourly: { time: [hourKey], soil_moisture_0_to_1cm: [0.31] },
}
const quakeJson = (minAgo: number) => ({
  Infogempa: {
    gempa: {
      DateTime: new Date(Date.now() - minAgo * 60_000).toISOString(),
      Coordinates: '-6.80,110.50',
      Magnitude: '5.2',
      Kedalaman: '10 km',
      Wilayah: 'Pusat gempa di laut 20 km BaratLaut Jepara',
      Dirasakan: 'III Jepara',
    },
  },
})

let failWeather = false
let failQuake = false
let liveBody: any = null
let liveFail = false
const realFetch = globalThis.fetch
globalThis.fetch = (async (url: any, init?: any) => {
  const u = String(url)
  const json = (b: any, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => b }) as any
  if (u.includes('open-meteo')) return failWeather ? json({}, false) : json(weatherJson)
  if (u.includes('bmkg')) return failQuake ? json({}, false) : json(quakeJson(30))
  if (u.includes('alat.test')) {
    assert.equal(init?.headers?.Authorization, 'Bearer rahasia')
    return liveFail ? json({}, false) : json(liveBody)
  }
  throw new Error('URL tidak diduga: ' + u)
}) as any

const cfg = { dataMode: 'demo', stationId: 'japan-01', stationName: 'Uji', stationLat: -6.734, stationLng: 110.88, liveApiUrl: '', liveApiToken: '' }
let passed = 0
const ok = (name: string) => { passed++; console.log('  ok -', name) }

// 1. status longsor per skenario
const base = { airTempC: 28, airHumidityPct: 80, soilMoisturePct: 40, rainfallMmPerH: 0, tiltDeg: 0.3, vibration: 0.01 }
assert.equal(landslideLevel(base).level, 'normal'); ok('normal')
assert.equal(landslideLevel({ ...base, rainfallMmPerH: 14, soilMoisturePct: 70 }).level, 'waspada'); ok('waspada')
assert.equal(landslideLevel({ ...base, rainfallMmPerH: 24, soilMoisturePct: 85, tiltDeg: 2.4 }).level, 'siaga'); ok('siaga')
assert.equal(landslideLevel({ ...base, tiltDeg: 5.8 }).level, 'bahaya'); ok('bahaya dari kemiringan')
assert.equal(landslideLevel({ ...base, rainfallMmPerH: 45, soilMoisturePct: 95 }).level, 'siaga'); ok('air saja maksimal siaga')

// 2. gempa
const q = (mag: number, km: number, minAgo: number) => ({ magnitude: mag, region: 'x', time: new Date(Date.now() - minAgo * 60_000).toISOString(), depthKm: 10, distanceKm: km, felt: '' })
assert.equal(earthquakeLevel(q(6.1, 85, 10)).level, 'bahaya')
assert.equal(earthquakeLevel(q(5.2, 120, 10)).level, 'siaga')
assert.equal(earthquakeLevel(q(6.5, 85, 60 * 12)).level, 'normal') // terlalu lama
assert.equal(earthquakeLevel(null).level, 'normal'); ok('level gempa')
assert.ok(Math.abs(haversineKm(0, 0, 0, 1) - 111.19) < 0.5); ok('jarak haversine')

// 3. mode demo, data dari API tiruan
const r = await getReading(cfg)
assert.equal(r.mode, 'demo')
assert.equal(r.sensors.airTempC, 27.4)
assert.equal(r.sensors.rainfallMmPerH, 0.6)
assert.equal(Math.round(r.sensors.soilMoisturePct), 62) // 0,31 / 0,5 = 62%
assert.equal(r.sources.rainfallMmPerH, 'open-meteo')
assert.equal(r.sources.tiltDeg, 'simulasi')
assert.ok(r.earthquake && r.earthquake.distanceKm! > 0 && r.earthquake.magnitude === 5.2)
assert.equal(computeStatus(r).landslide.level, 'normal'); ok('demo: cuaca dan gempa terbaca')

// waktu data = waktu pengamatan Open-Meteo, bukan waktu panggilan; titik data cuaca dari API
assert.ok(Math.abs(Date.parse(r.timestamp) - Date.now()) < 61_000)
assert.equal(r.timestamp.slice(0, 16), nowIso.slice(0, 16)); ok('demo: timestamp = waktu pengamatan')
assert.deepEqual(r.weatherPoint, { lat: -6.7, lng: 110.875, elevationM: 563 }); ok('demo: titik data cuaca dari API')
assert.equal(r.earthquake!.lat, -6.8); assert.equal(r.earthquake!.lng, 110.5); ok('gempa: koordinat pusat gempa')

// 4. skenario simulasi menimpa nilai dan ditandai simulasi
setSimulation({ scenario: 'bahaya', quake: true })
const r2 = await getReading(cfg)
assert.equal(computeStatus(r2).landslide.level, 'bahaya')
assert.equal(computeStatus(r2).earthquake.level, 'bahaya')
assert.equal(r2.sources.rainfallMmPerH, 'simulasi'); ok('demo: skenario bahaya + gempa')
assert.ok(r2.earthquake!.lat != null && r2.earthquake!.distanceKm! > 50 && r2.earthquake!.distanceKm! < 120); ok('simulasi gempa: koordinat dan jarak')
setSimulation({ scenario: 'auto', quake: false })

// 5. API cuaca mati -> demo tetap jalan, ada peringatan
clearCache(); failWeather = true
const r3 = await getReading(cfg)
assert.ok(r3.warnings.some((w) => w.includes('Open-Meteo')))
assert.equal(r3.sources.airTempC, 'simulasi'); assert.equal(r3.weatherPoint, null); ok('demo: cadangan saat Open-Meteo gagal')
failWeather = false

// 6. mode live: pemetaan, token, dan TIDAK ada cadangan simulasi
clearCache()
const liveCfg = { ...cfg, dataMode: 'live', liveApiUrl: 'https://alat.test/data', liveApiToken: 'rahasia' }
liveBody = { timestamp: nowIso, sensors: { ...base, tiltDeg: 1.5 }, device: { solar: 'baik', signal: 'terhubung', batteryPct: 77 } }
const r4 = await getReading(liveCfg)
assert.equal(r4.mode, 'live'); assert.equal(r4.sensors.tiltDeg, 1.5); assert.equal(r4.device.batteryPct, 77)
assert.equal(r4.sources.tiltDeg, 'alat'); assert.equal(r4.weatherPoint, null); ok('live: data alat terbaca')

liveFail = true
await assert.rejects(() => getReading(liveCfg), /membalas 500/); ok('live: error, bukan angka palsu')
liveFail = false
liveBody = { timestamp: nowIso, sensors: { ...base, tiltDeg: 'abc' } }
await assert.rejects(() => getReading(liveCfg), /tidak valid/); ok('live: nilai rusak ditolak')
assert.throws(() => mapLive({ sensors: base, timestamp: 'bukan tanggal' }), /timestamp/); ok('live: timestamp rusak ditolak')
await assert.rejects(() => getReading({ ...liveCfg, liveApiUrl: '' }), /LIVE_API_URL/); ok('live: URL kosong ditolak')

globalThis.fetch = realFetch
console.log(`\n${passed} pengujian lulus`)

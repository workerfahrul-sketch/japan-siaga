import type { Earthquake, Level, LevelResult, MonitoringStatus, Reading, Sensors } from '../../types/monitoring'

/**
 * AMBANG BATAS SEMENTARA UNTUK DEMO.
 * Angka di bawah ini BUKAN hasil kajian. Tentukan angka final bersama tim electrical
 * dan BPBD sebelum sistem dipakai untuk peringatan sungguhan.
 */
export const THRESHOLDS = {
  rainfallMmPerH: { waspada: 10, siaga: 20, bahaya: 40 },
  soilMoisturePct: { waspada: 65, siaga: 80, bahaya: 92 },
  tiltDeg: { waspada: 1, siaga: 2, bahaya: 5 },
  vibration: { waspada: 0.05, siaga: 0.15, bahaya: 0.5 },
  quake: {
    windowHours: 6,
    siaga: { magnitude: 5, distanceKm: 200 },
    bahaya: { magnitude: 6, distanceKm: 300 },
  },
} as const

const RANK: Record<Level, number> = { normal: 0, waspada: 1, siaga: 2, bahaya: 3 }

export const maxLevel = (...ls: Level[]): Level => ls.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'normal' as Level)

function byThreshold(value: number, t: { waspada: number; siaga: number; bahaya: number }): Level {
  if (value >= t.bahaya) return 'bahaya'
  if (value >= t.siaga) return 'siaga'
  if (value >= t.waspada) return 'waspada'
  return 'normal'
}

export function sensorLevels(s: Sensors) {
  return {
    rain: byThreshold(s.rainfallMmPerH, THRESHOLDS.rainfallMmPerH),
    soil: byThreshold(s.soilMoisturePct, THRESHOLDS.soilMoisturePct),
    tilt: byThreshold(s.tiltDeg, THRESHOLDS.tiltDeg),
    vibration: byThreshold(s.vibration, THRESHOLDS.vibration),
  }
}

export function landslideLevel(s: Sensors): LevelResult {
  const l = sensorLevels(s)
  const reasons: string[] = []

  // Faktor air: hujan lebat dan tanah jenuh bersamaan sudah cukup untuk Siaga.
  // Air saja tidak langsung Bahaya, karena Bahaya butuh tanda pergerakan tanah.
  let water: Level = 'normal'
  if (RANK[l.rain] >= RANK.siaga && RANK[l.soil] >= RANK.siaga) water = 'siaga'
  else if (RANK[l.rain] >= RANK.waspada || RANK[l.soil] >= RANK.waspada) water = 'waspada'
  if (l.rain !== 'normal') reasons.push(`Hujan ${s.rainfallMmPerH.toFixed(1)} mm/jam`)
  if (l.soil !== 'normal') reasons.push(`Tanah ${Math.round(s.soilMoisturePct)}% jenuh`)

  // Faktor gerakan: kemiringan dan getaran langsung menentukan level.
  const movement = maxLevel(l.tilt, l.vibration)
  if (l.tilt !== 'normal') reasons.push(`Kemiringan ${s.tiltDeg.toFixed(1)}°`)
  if (l.vibration !== 'normal') reasons.push(`Getaran ${s.vibration.toFixed(2)} g`)

  return { level: maxLevel(water, movement), reasons }
}

export function earthquakeLevel(q: Earthquake | null, now = Date.now()): LevelResult {
  if (!q) return { level: 'normal', reasons: [] }
  const ageH = (now - Date.parse(q.time)) / 3_600_000
  if (!Number.isFinite(ageH) || ageH > THRESHOLDS.quake.windowHours || q.distanceKm == null) {
    return { level: 'normal', reasons: [] }
  }
  const T = THRESHOLDS.quake
  const why = `Gempa M ${q.magnitude.toFixed(1)}, ${Math.round(q.distanceKm)} km dari lokasi`
  if (q.magnitude >= T.bahaya.magnitude && q.distanceKm <= T.bahaya.distanceKm) return { level: 'bahaya', reasons: [why] }
  if (q.magnitude >= T.siaga.magnitude && q.distanceKm <= T.siaga.distanceKm) return { level: 'siaga', reasons: [why] }
  return { level: 'normal', reasons: [] }
}

export function computeStatus(r: Reading, now = Date.now()): MonitoringStatus {
  const landslide = landslideLevel(r.sensors)
  const earthquake = earthquakeLevel(r.earthquake, now)
  return {
    landslide,
    earthquake,
    overall: maxLevel(landslide.level, earthquake.level),
    sensors: sensorLevels(r.sensors),
  }
}

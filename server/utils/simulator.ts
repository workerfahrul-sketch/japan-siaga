import { haversineKm } from './sources'
import type { Earthquake, Scenario, SensorKey, Sensors, SimulationState, SourceKind } from '../../types/monitoring'

// Status simulasi disimpan di memori server dan berlaku untuk semua pengunjung.
// Karena itu panel simulasi hanya aktif di mode demo.
const state: SimulationState = { scenario: 'auto', quake: false }

export const getSimulation = (): SimulationState => ({ ...state })

export function setSimulation(input: Partial<SimulationState>): SimulationState {
  const ok: Scenario[] = ['auto', 'normal', 'waspada', 'siaga', 'bahaya']
  if (input.scenario && ok.includes(input.scenario)) state.scenario = input.scenario
  if (typeof input.quake === 'boolean') state.quake = input.quake
  return getSimulation()
}

const FIXED: Record<Exclude<Scenario, 'auto'>, Pick<Sensors, 'rainfallMmPerH' | 'soilMoisturePct' | 'tiltDeg' | 'vibration'>> = {
  normal: { rainfallMmPerH: 0, soilMoisturePct: 42, tiltDeg: 0.3, vibration: 0.01 },
  waspada: { rainfallMmPerH: 14, soilMoisturePct: 70, tiltDeg: 0.6, vibration: 0.02 },
  siaga: { rainfallMmPerH: 24, soilMoisturePct: 85, tiltDeg: 2.4, vibration: 0.08 },
  bahaya: { rainfallMmPerH: 38, soilMoisturePct: 94, tiltDeg: 5.8, vibration: 0.6 },
}

const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp

// Kemiringan dan getaran tidak punya API gratis, jadi selalu simulasi.
// Mode 'auto' memakai nilai tenang yang bergoyang sedikit agar terlihat hidup.
export function applySimulation(
  sensors: Sensors,
  sources: Record<SensorKey, SourceKind>,
  quake: Earthquake | null,
  now = Date.now(),
  station: { lat: number; lng: number } = { lat: -6.7086, lng: 110.8917 },
): { sensors: Sensors; sources: Record<SensorKey, SourceKind>; earthquake: Earthquake | null } {
  const out = { ...sensors }
  const src = { ...sources }
  const wave = Math.sin(now / 60_000)

  if (state.scenario === 'auto') {
    out.tiltDeg = round(0.3 + 0.05 * wave, 2)
    out.vibration = round(0.01 + 0.005 * Math.abs(wave), 3)
    src.tiltDeg = 'simulasi'
    src.vibration = 'simulasi'
  } else {
    Object.assign(out, FIXED[state.scenario])
    ;(['rainfallMmPerH', 'soilMoisturePct', 'tiltDeg', 'vibration'] as SensorKey[]).forEach((k) => (src[k] = 'simulasi'))
  }

  let earthquake = quake
  if (state.quake) {
    const qLat = station.lat + 0.55
    const qLng = station.lng - 0.45
    earthquake = {
      lat: qLat,
      lng: qLng,
      magnitude: 6.1,
      region: 'Simulasi gempa dekat lokasi',
      time: new Date(now - 10 * 60_000).toISOString(),
      depthKm: 12,
      distanceKm: haversineKm(station.lat, station.lng, qLat, qLng),
      felt: 'Data simulasi',
    }
  }
  return { sensors: out, sources: src, earthquake }
}

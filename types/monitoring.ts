export type Level = 'normal' | 'waspada' | 'siaga' | 'bahaya'
export type SensorKey = 'airTempC' | 'airHumidityPct' | 'soilMoisturePct' | 'rainfallMmPerH' | 'tiltDeg' | 'vibration'
export type SourceKind = 'open-meteo' | 'simulasi' | 'alat'

export interface Sensors {
  airTempC: number
  airHumidityPct: number
  soilMoisturePct: number // 0-100
  rainfallMmPerH: number
  tiltDeg: number
  vibration: number // satuan disepakati dengan tim electrical (di sini: g)
}

export interface Earthquake {
  lat: number | null
  lng: number | null
  magnitude: number
  region: string
  time: string // ISO
  depthKm: number | null
  distanceKm: number | null
  felt: string
}

export interface Device {
  solar: 'baik' | 'bermasalah'
  signal: 'terhubung' | 'terputus'
  batteryPct: number
}

export interface Reading {
  station: { id: string; name: string; lat: number; lng: number }
  timestamp: string // ISO
  mode: 'demo' | 'live'
  sensors: Sensors
  sources: Record<SensorKey, SourceKind>
  device: Device
  // Titik kotak data cuaca yang dipakai Open-Meteo (hanya mode demo). Bisa sedikit beda dari titik pemantauan.
  weatherPoint: { lat: number; lng: number; elevationM: number | null } | null
  earthquake: Earthquake | null
  warnings: string[]
}

export interface LevelResult {
  level: Level
  reasons: string[]
}

export interface MonitoringStatus {
  landslide: LevelResult
  earthquake: LevelResult
  overall: Level
  sensors: { rain: Level; soil: Level; tilt: Level; vibration: Level }
}

export interface MonitoringResponse extends Reading {
  status: MonitoringStatus
}

export type Scenario = 'auto' | 'normal' | 'waspada' | 'siaga' | 'bahaya'
export interface SimulationState {
  scenario: Scenario
  quake: boolean
}

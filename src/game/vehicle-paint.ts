export const VEHICLE_PAINT_KEY = 'ironrift.vehicle.paint.v1'
export const MAX_VEHICLE_PAINT_STROKES = 120

export type VehiclePaintStroke = {
  x: number
  y: number
  color: string
  size: number
}

export type VehiclePaintData = {
  strokes: VehiclePaintStroke[]
}

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value))

export function sanitizeVehiclePaint(value: unknown): VehiclePaintData {
  const strokes = Array.isArray((value as { strokes?: unknown } | null)?.strokes)
    ? (value as { strokes: unknown[] }).strokes
    : []
  return {
    strokes: strokes.slice(0, MAX_VEHICLE_PAINT_STROKES).flatMap(item => {
      if (!item || typeof item !== 'object') return []
      const stroke = item as Partial<VehiclePaintStroke>
      const color = typeof stroke.color === 'string' && /^#[0-9a-f]{6}$/i.test(stroke.color) ? stroke.color : '#ff9a2e'
      const x = typeof stroke.x === 'number' && Number.isFinite(stroke.x) ? clamp(stroke.x, 0, 1) : 0.5
      const y = typeof stroke.y === 'number' && Number.isFinite(stroke.y) ? clamp(stroke.y, 0, 1) : 0.5
      const size = typeof stroke.size === 'number' && Number.isFinite(stroke.size) ? clamp(stroke.size, 2, 64) : 12
      return [{ x, y, color, size }]
    }),
  }
}

export function loadVehiclePaint(): VehiclePaintData {
  try {
    return sanitizeVehiclePaint(JSON.parse(localStorage.getItem(VEHICLE_PAINT_KEY) ?? 'null'))
  } catch {
    return { strokes: [] }
  }
}

export function saveVehiclePaint(value: VehiclePaintData): VehiclePaintData {
  const clean = sanitizeVehiclePaint(value)
  try { localStorage.setItem(VEHICLE_PAINT_KEY, JSON.stringify(clean)) } catch { /* storage can be disabled */ }
  return clean
}

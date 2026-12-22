export type InventoryItem = { id: string; label: string; kind: 'character' | 'vehicle'; price: number; status: 'available' | 'pending' }
export type InventoryState = { credits: number; owned: string[] }

export const AI_CATALOG: InventoryItem[] = [
  { id: 'ai_character_wraith', label: 'AI CHARACTER · WRAITH', kind: 'character', price: 250, status: 'available' },
  { id: 'ai_character_scout', label: 'AI CHARACTER · SCOUT', kind: 'character', price: 300, status: 'available' },
  { id: 'ai_vehicle_dune', label: 'AI VEHICLE · DUNE RUNNER', kind: 'vehicle', price: 600, status: 'pending' },
  { id: 'ai_vehicle_bastion', label: 'AI VEHICLE · BASTION', kind: 'vehicle', price: 800, status: 'pending' },
]

const KEY = 'ironrift.test.inventory.v1'
const DEFAULT: InventoryState = { credits: 2000, owned: ['ai_character_wraith'] }

export function loadInventory(): InventoryState {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<InventoryState> | null
    return { credits: Number.isFinite(value?.credits) ? Math.max(0, Math.floor(value!.credits!)) : DEFAULT.credits, owned: Array.isArray(value?.owned) ? value!.owned.filter(id => typeof id === 'string') : [...DEFAULT.owned] }
  } catch { return { ...DEFAULT, owned: [...DEFAULT.owned] } }
}

export function purchaseTestItem(state: InventoryState, item: InventoryItem): { state: InventoryState; ok: boolean; message: string } {
  if (item.status === 'pending') return { state, ok: false, message: 'AI ASSET GENERATION PENDING · CREDITS REQUIRED' }
  if (state.owned.includes(item.id)) return { state, ok: false, message: 'ALREADY IN TEST INVENTORY' }
  if (state.credits < item.price) return { state, ok: false, message: 'NOT ENOUGH TEST CREDITS' }
  const next = { credits: state.credits - item.price, owned: [...state.owned, item.id] }
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* storage can be disabled */ }
  return { state: next, ok: true, message: `${item.label} ADDED TO TEST INVENTORY` }
}

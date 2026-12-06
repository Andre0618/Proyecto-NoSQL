import { redis } from "./redis"
import { BusinessError } from "./errors"

// Comanda en curso: lo que el mesero va armando para una mesa antes de enviarlo. Vive solo en Redis
// (se renueva con cada cambio y desaparece sola si nadie la toca). Al confirmarla pasa a la base como
// ítems de la orden; el borrador no descuenta inventario hasta entonces.
export const COMANDA_TTL_SECONDS = 4 * 60 * 60

export type DraftItem = { productId: string; quantity: number }
export type ComandaDraft = { tableId: string; userId: string; items: DraftItem[]; updatedAt: string }

const key = (restaurantId: string, tableId: string) => `comanda:${restaurantId}:${tableId}`

// Aquí Redis no es opcional: si no responde, se avisa en vez de aparentar que se guardó
const need = async <T>(op: () => Promise<T>): Promise<T> => {
  try {
    return await op()
  } catch (err) {
    console.error("[redis] comanda:", (err as Error).message)
    throw new BusinessError("STORE_UNAVAILABLE")
  }
}

export const getDraft = (restaurantId: string, tableId: string) =>
  need(async () => {
    const raw = await redis.get(key(restaurantId, tableId))
    return raw ? (JSON.parse(raw) as ComandaDraft) : null
  })

export const saveDraft = (restaurantId: string, draft: ComandaDraft) =>
  need(async () => {
    await redis.set(key(restaurantId, draft.tableId), JSON.stringify(draft), "EX", COMANDA_TTL_SECONDS)
    return draft
  })

export const clearDraft = (restaurantId: string, tableId: string) =>
  need(async () => { await redis.del(key(restaurantId, tableId)) })

// uso interno (cobrar o cancelar la orden): no debe hacer fallar la operación principal
export const clearDraftQuietly = async (restaurantId: string, tableId: string | null | undefined) => {
  if (!tableId) return
  try { await redis.del(key(restaurantId, tableId)) } catch { /* el borrador vence solo */ }
}

// junta renglones repetidos del mismo producto
export const mergeItems = (items: DraftItem[]): DraftItem[] => {
  const byProduct = new Map<string, number>()
  for (const i of items) byProduct.set(i.productId, (byProduct.get(i.productId) ?? 0) + i.quantity)
  return [...byProduct].map(([productId, quantity]) => ({ productId, quantity }))
}

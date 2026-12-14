import { redis, failOpen } from "./redis"

// Caché de las cifras financieras de cada restaurante.
//   finance:version:{restaurante}                      contador que sube con cada cambio de dinero
//   finance:{nombre}:{restaurante}:{versión}           el valor calculado con esa versión (vence solo)
// Invalidar es subir la versión: las entradas viejas dejan de leerse sin tener que buscarlas. Así un cálculo que
// empezó antes del cambio se guarda bajo la versión vieja y nunca pisa las cifras nuevas.
// Si Redis no responde, se calcula desde la base; el TTL limita lo que podría quedar desactualizado.

export const TOTALS_TTL_SECONDS = 5 * 60
export const DASHBOARD_TTL_SECONDS = 60

const versionKey = (restaurantId: string) => `finance:version:${restaurantId}`

export type CacheStatus = "HIT" | "MISS" | "OFF"

export const cached = async <T>(
  restaurantId: string,
  name: string,
  ttlSeconds: number,
  compute: () => Promise<T>
): Promise<{ value: T; status: CacheStatus }> => {
  // "" = todavía no hay cambios registrados; null = Redis caído
  const version = await failOpen<string | null>("caché financiera", async () => (await redis.get(versionKey(restaurantId))) ?? "", null)
  if (version === null) return { value: await compute(), status: "OFF" }

  const key = `finance:${name}:${restaurantId}:${version || 0}`
  const raw = await failOpen("caché financiera", () => redis.get(key), null)
  if (raw) return { value: JSON.parse(raw) as T, status: "HIT" }

  const value = await compute()
  await failOpen("caché financiera", () => redis.set(key, JSON.stringify(value), "EX", ttlSeconds), null)
  return { value, status: "MISS" }
}

// Se llama después de confirmar en la base cualquier cambio de dinero: cobros, movimientos, pagos, compras y cierres
export const invalidateFinance = async (restaurantId: string): Promise<void> => {
  await failOpen("invalidación de la caché financiera", () => redis.incr(versionKey(restaurantId)), 0)
}

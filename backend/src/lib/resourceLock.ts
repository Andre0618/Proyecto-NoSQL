import { randomUUID } from "crypto"
import { redis, failOpen } from "./redis"
import { BusinessError } from "./errors"

// Bloqueo distribuido en Redis (SET NX PX + token): evita que dos meseros operen la misma mesa a la vez
// (dos "abrir mesa" que crean dos órdenes, cobrar mientras otro agrega un producto, etc.).
// El bloqueo vence solo (TTL) por si el servidor se cae a mitad de la operación, y se libera únicamente
// si el token sigue siendo el nuestro.
const RELEASE = `
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end
`

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export const tableLockKey = (restaurantId: string, tableId: string) => `lock:table:${restaurantId}:${tableId}`
export const orderLockKey = (restaurantId: string, orderId: string) => `lock:order:${restaurantId}:${orderId}`

type Options = { ttlMs?: number; waitMs?: number }

export const withLock = async <T>(key: string, fn: () => Promise<T>, { ttlMs = 15_000, waitMs = 2_000 }: Options = {}): Promise<T> => {
  const token = randomUUID()
  const deadline = Date.now() + waitMs

  // null = Redis no responde: se sigue sin bloqueo (las transacciones de la base siguen protegiendo los datos)
  let acquired: boolean | null = false
  for (;;) {
    acquired = await failOpen<boolean | null>("lock", async () => (await redis.set(key, token, "PX", ttlMs, "NX")) === "OK", null)
    if (acquired !== false || Date.now() >= deadline) break
    await sleep(60 + Math.random() * 60)
  }
  if (acquired === false) throw new BusinessError("TABLE_LOCKED")

  try {
    return await fn()
  } finally {
    if (acquired) await failOpen("unlock", () => redis.eval(RELEASE, 1, key, token), 0)
  }
}

// La mesa es lo que se bloquea; una orden sin mesa se bloquea por su propio id
export const withTableLock = <T>(
  restaurantId: string,
  target: { tableId?: string | null; orderId?: string },
  fn: () => Promise<T>,
  options?: Options
): Promise<T> => {
  const key = target.tableId
    ? tableLockKey(restaurantId, target.tableId)
    : orderLockKey(restaurantId, target.orderId ?? "sin-orden")
  return withLock(key, fn, options)
}
